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
import {
  DrizzleCharacterDerivedStateRepository,
  DrizzleCharacterRepository
} from '@storywarden/characters/testing';
import { createLiveSession } from '../../testing/live-session';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

const campaignId = 'campaign-srd5e-stale-cache';
const characterId = 'pc_cleric_1';
const resolution = z.looseObject({ total: z.number() });

/** What an earlier version of the `srd5e_v1` provider left in a stored Cleric's derived cache. */
const VERSION_ONE_CACHE = {
  checks: { default: { total: 0 } },
  saves: { default: { total: 0 } }
};
const VERSION_TWO_CACHE = { attacks: { default: { hitBonus: 4 } } };

/**
 * A data directory with an `srd5e-basic` campaign and a Cleric stored the way an earlier version
 * of the `srd5e_v1` provider left it: a sheet without skill proficiencies, the derived cache that
 * version wrote, and a derived state compiled by that version.
 */
async function seedStoredCleric(
  dataDir: string,
  stored: { providerVersion: string; derivedCache: Record<string, unknown> }
) {
  const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);

  new DrizzleCampaignRepository(drizzle).ensure({
    id: campaignId,
    name: 'Stale cache',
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
  new DrizzleCharacterRepository(drizzle).upsert({
    id: characterId,
    campaignId,
    systemModuleId: 'srd5e-basic',
    systemModuleVersion: '1.0.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Elian', className: 'Cleric', species: 'Dwarf', background: 'Acolyte' },
      mechanics: {
        level: 1,
        advancement: {
          tracks: [{ trackId: 'class_progression', rank: 1, selections: [], breakpointIds: [] }]
        },
        abilities: {
          strength: 14,
          dexterity: 8,
          constitution: 14,
          intelligence: 10,
          wisdom: 17,
          charisma: 12
        },
        equipped: { armor: 'chain_shirt', shield: 'shield', weapons: ['mace'] },
        preparedSpells: ['bless']
      }
    },
    derivedCache: { displayName: 'Elian', summary: ['Cleric'], ...stored.derivedCache }
  });
  new DrizzleCharacterDerivedStateRepository(drizzle).upsert({
    characterId,
    advancementState: { tracks: [] },
    document: {
      providerId: 'srd5e_v1',
      providerVersion: stored.providerVersion,
      sourceSheetVersion: 1,
      compiledAt: '2026-11-29T12:00:00.000Z',
      outputs: []
    }
  });

  return drizzle;
}

describe('session startup', () => {
  it("compiles again a character's derived state that an earlier provider version compiled, so its checks and saves resolve", async () => {
    const dataDir = await createTempDir();
    const drizzle = await seedStoredCleric(dataDir, {
      providerVersion: '1',
      derivedCache: VERSION_ONE_CACHE
    });
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, campaignId, agentRuntime: scripted.runtime }
    );
    const results: unknown[] = [];
    const actor = { source: 'auto', reasonCode: 'spec' };
    const actorSubject = { kind: 'character', id: characterId };
    const target = { kind: 'dc', value: 10, visibility: 'public' };

    scripted.queueRuns(async ({ callTool }) => {
      results.push(
        await callTool('resolve_save', {
          profileId: 'saving_throw',
          profileArguments: { ability: 'wisdom' },
          actorSubject,
          actor,
          target
        }),
        await callTool('resolve_check', {
          profileId: 'skill_check',
          profileArguments: { skill: 'religion' },
          actorSubject,
          actor,
          target
        })
      );

      return 'resolved';
    });

    await expect(session.runGmTurn('I pray, then read the altar.')).resolves.toEqual({
      text: 'resolved'
    });
    // Wisdom 17 (+3) with the Cleric's saving throw proficiency (+2); Religion from Intelligence
    // 10 (+0), since the old sheet records no skill proficiency.
    expect(results.map((result) => resolution.parse(result).total)).toEqual([5, 0]);
    expect(
      new DrizzleCharacterDerivedStateRepository(drizzle).get(characterId)?.document.providerVersion
    ).toBe('3');
    expect(new DrizzleCharacterRepository(drizzle).get(characterId)?.derivedCache).toMatchObject({
      checks: { wisdom: { total: 3 } },
      saves: { wisdom: { total: 5 } },
      skills: { religion: { total: 0 } }
    });
    await session.close();
  });

  it('compiles again a character that version 2 compiled, so its weapon attack reads its weapon', async () => {
    const dataDir = await createTempDir();
    const drizzle = await seedStoredCleric(dataDir, {
      providerVersion: '2',
      derivedCache: VERSION_TWO_CACHE
    });
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, campaignId, agentRuntime: scripted.runtime }
    );
    const results: unknown[] = [];

    scripted.queueRuns(async ({ callTool }) => {
      results.push(
        await callTool('resolve_attack', {
          profileId: 'weapon_attack',
          profileArguments: { weapon: 'mace' },
          actorSubject: { kind: 'character', id: characterId },
          actor: { source: 'auto', reasonCode: 'spec' },
          targetOverride: { kind: 'armor_class', value: 12, visibility: 'public' }
        })
      );

      return 'swung';
    });

    await expect(session.runGmTurn('I swing my mace.')).resolves.toEqual({ text: 'swung' });
    // The Mace: Strength 14 (+2) and the Cleric's proficiency bonus with Simple weapons (+2).
    expect(results.map((result) => resolution.parse(result).total)).toEqual([4]);
    expect(
      new DrizzleCharacterDerivedStateRepository(drizzle).get(characterId)?.document.providerVersion
    ).toBe('3');
    const derivedCache = new DrizzleCharacterRepository(drizzle).get(characterId)?.derivedCache;
    expect(derivedCache).toMatchObject({ attacks: { mace: { hitBonus: 4 } } });
    expect(derivedCache).not.toHaveProperty('attacks.default');
    await session.close();
  });
});
