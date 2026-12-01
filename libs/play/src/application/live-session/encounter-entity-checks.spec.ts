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
const runtimeStateSchema = z.looseObject({
  resources: z.array(
    z.looseObject({ resourceId: z.string(), currentValue: z.number(), maxValue: z.number() })
  ),
  effects: z.array(z.looseObject({ effectId: z.string() }))
});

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

  it("starts an srd5e-basic creature's resources from its stat block, which the runtime state tools change until it is removed", async () => {
    const dataDir = await createTempDir();
    await seedCampaign(dataDir);
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, campaignId, agentRuntime: scripted.runtime }
    );
    const states = new Map<string, z.infer<typeof runtimeStateSchema>>();
    let refusal = '';

    scripted.queueRuns(async ({ callTool }) => {
      const readState = async (subject: Record<string, unknown>) =>
        runtimeStateSchema.parse(await callTool('get_runtime_state', { subject }));
      const instantiate = async (id: string) => ({
        kind: 'encounter_entity',
        id: entitySchema.parse(
          await callTool('instantiate_encounter_entity', {
            encounterId: 'enc_goblins',
            blueprintRef: { kind: 'creature', id }
          })
        ).id
      });
      const goblin = await instantiate('goblin_warrior');
      const skeleton = await instantiate('skeleton');

      states.set('goblin', await readState(goblin));
      states.set('skeleton', await readState(skeleton));
      await callTool('spend_resource', {
        subject: goblin,
        resourceId: 'hit_points',
        amount: 4,
        reasonCode: 'greatsword_hit'
      });
      await callTool('apply_effect', {
        subject: goblin,
        effectId: 'frightened',
        reasonCode: 'turn_undead'
      });
      states.set('goblin hit', await readState(goblin));
      await callTool('remove_encounter_entity', { entityId: goblin.id, reasonCode: 'fled' });
      refusal = await callTool('spend_resource', {
        subject: goblin,
        resourceId: 'hit_points',
        amount: 1,
        reasonCode: 'parting_shot'
      }).then(
        () => 'spent',
        (error: unknown) => (error instanceof Error ? error.message : String(error))
      );

      return 'tracked';
    });

    await expect(session.runGmTurn('The goblins spring their ambush.')).resolves.toEqual({
      text: 'tracked'
    });

    const hitPoints = (name: string) =>
      states.get(name)?.resources.find((resource) => resource.resourceId === 'hit_points');

    // The stat blocks' hit points: the Goblin Warrior's 10, the Skeleton's 13. A creature has no
    // spell slots, hit dice or class features, so those start at 0 of 0.
    expect(hitPoints('goblin')).toMatchObject({ currentValue: 10, maxValue: 10 });
    expect(hitPoints('skeleton')).toMatchObject({ currentValue: 13, maxValue: 13 });
    expect(states.get('goblin')?.resources).toHaveLength(7);
    expect(
      states
        .get('goblin')
        ?.resources.filter((resource) => resource.resourceId !== 'hit_points')
        .every((resource) => resource.currentValue === 0 && resource.maxValue === 0)
    ).toBe(true);
    expect(hitPoints('goblin hit')).toMatchObject({ currentValue: 6, maxValue: 10 });
    expect(states.get('goblin hit')?.effects).toEqual([
      expect.objectContaining({ effectId: 'frightened' })
    ]);
    expect(refusal).toMatch(/^Encounter entity was removed: /);
    expect(
      session
        .listEvents(100)
        .filter((event) => event.kind === 'encounter_entity_resources_initialized')
    ).toEqual([
      expect.objectContaining({ visibility: 'public', turnId: expect.any(String) }),
      expect.objectContaining({ visibility: 'public', turnId: expect.any(String) })
    ]);
    await session.close();
  });
});
