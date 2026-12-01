import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { createScriptedAgentRuntime, drizzleDatabaseOn } from '@storywarden/core/testing';
import {
  buildDefaultCampaignPolicyFileContents,
  DrizzleCampaignRepository
} from '@storywarden/campaigns/testing';
import { createLiveSession } from '../../testing/live-session';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

const campaignId = 'campaign-srd5e-goblins';

const modifierSchema = z.looseObject({ value: z.number(), source: z.string() });
const resolutionSchema = z.looseObject({
  total: z.number(),
  modifiers: z.array(modifierSchema),
  opponentModifiers: z.array(modifierSchema).optional(),
  target: z.looseObject({ kind: z.string(), value: z.number() })
});
const entitySchema = z.looseObject({ id: z.string() });

/** A data directory with an `srd5e-basic` campaign and its policy. */
async function seedCampaign(dataDir: string) {
  const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
  runMigrations(db);

  new DrizzleCampaignRepository(drizzleDatabaseOn(db)).ensure({
    id: campaignId,
    name: 'Goblin ambush',
    playMode: 'solo',
    systemModuleId: 'srd5e-basic',
    systemModuleVersion: '1.0.0',
    locale: 'en',
    activePolicyVersion: 1
  });
  await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), { recursive: true });
  await fs.writeFile(
    path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
    buildDefaultCampaignPolicyFileContents({ locale: 'en', version: 1 }),
    'utf8'
  );
}

describe('encounter entities in a live session', () => {
  it("resolves checks, saves, attacks and contests with an srd5e-basic creature's numbers", async () => {
    const dataDir = await createTempDir();
    await seedCampaign(dataDir);
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, campaignId, agentRuntime: scripted.runtime }
    );
    const fighter = {
      kind: 'character',
      id: (await session.characters.importTemplate('ironvale-fighter')).characterId
    };
    const cleric = {
      kind: 'character',
      id: (await session.characters.importTemplate('briarbridge-cleric')).characterId
    };
    const auto = { source: 'auto', reasonCode: 'spec' };
    const results = new Map<string, unknown>();

    scripted.queueRuns(async ({ callTool }) => {
      const instantiated = await callTool('instantiate_encounter_entity', {
        encounterId: 'enc_goblins',
        blueprintRef: { kind: 'creature', id: 'goblin_warrior' },
        sideKey: 'goblins'
      });
      const goblin = { kind: 'encounter_entity', id: entitySchema.parse(instantiated).id };

      results.set(
        'fighter attacks the goblin',
        await callTool('resolve_attack', {
          profileId: 'weapon_attack',
          profileArguments: { weapon: 'greatsword' },
          actorSubject: fighter,
          opponentSubject: goblin,
          actor: auto
        })
      );
      results.set(
        'goblin saves',
        await callTool('resolve_save', {
          profileId: 'saving_throw',
          profileArguments: { ability: 'dexterity' },
          actorSubject: goblin,
          actor: auto,
          target: { kind: 'dc', value: 13, visibility: 'public' }
        })
      );
      results.set(
        'goblin hides',
        await callTool('resolve_check', {
          profileId: 'skill_check',
          profileArguments: { skill: 'stealth' },
          actorSubject: goblin,
          actor: auto,
          target: { kind: 'dc', value: 12, visibility: 'public' }
        })
      );
      results.set(
        "goblin resists the cleric's spell",
        await callTool('resolve_contest', {
          profileId: 'spell_save',
          profileArguments: { ability: 'wisdom' },
          actorSubject: cleric,
          opponentSubject: goblin,
          actor: { source: 'passive', reasonCode: 'spell_save_dc' },
          opponent: { source: 'rolled' }
        })
      );
      results.set(
        'goblin attacks the fighter',
        await callTool('resolve_attack', {
          profileId: 'weapon_attack',
          profileArguments: { weapon: 'scimitar' },
          actorSubject: goblin,
          opponentSubject: fighter,
          actor: auto
        })
      );

      return 'resolved';
    });

    await expect(session.runGmTurn('The goblins spring their ambush.')).resolves.toEqual({
      text: 'resolved'
    });

    const resolution = (name: string) => resolutionSchema.parse(results.get(name));

    // The Goblin Warrior's stat block: Armor Class 15, Dexterity save +2, Stealth +6, Wisdom save
    // -1 against the Cleric's spell save DC 13, and its Scimitar action's +4; the Fighter's chain
    // mail gives Armor Class 16.
    expect(resolution('fighter attacks the goblin').target).toMatchObject({
      kind: 'armor_class',
      value: 15
    });
    expect(resolution('goblin saves')).toMatchObject({
      total: 2,
      modifiers: [{ value: 2, source: 'derived_cache' }]
    });
    expect(resolution('goblin hides').total).toBe(6);
    expect(resolution("goblin resists the cleric's spell")).toMatchObject({
      total: 13,
      opponentModifiers: [{ value: -1, source: 'derived_cache' }]
    });
    expect(resolution('goblin attacks the fighter')).toMatchObject({
      total: 4,
      modifiers: [{ value: 4, source: 'derived_cache' }],
      target: { kind: 'armor_class', value: 16 }
    });
    await session.close();
  });
});
