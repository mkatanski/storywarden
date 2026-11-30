import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import YAML from 'yaml';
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
  DrizzleCharacterRepository,
  DrizzleRuntimeSubjectResourceRepository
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

/** A data directory with an `srd5e-basic` campaign and its policy, and its database. */
async function seedCampaign(dataDir: string) {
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

  return drizzle;
}

/** A level 1 character's sheet: its identity, abilities and equipment, with the rest it needs. */
function levelOneSheet(input: {
  identity: Record<string, string>;
  abilities: Record<string, number>;
  weapons: string[];
  armor: string;
  shield: string | null;
  skillProficiencies?: Record<string, string[]>;
  preparedSpells: string[];
}) {
  return {
    identity: input.identity,
    mechanics: {
      level: 1,
      advancement: {
        tracks: [{ trackId: 'class_progression', rank: 1, selections: [], breakpointIds: [] }]
      },
      abilities: input.abilities,
      ...(input.skillProficiencies ? { skillProficiencies: input.skillProficiencies } : {}),
      equipped: { armor: input.armor, shield: input.shield, weapons: input.weapons },
      preparedSpells: input.preparedSpells
    }
  };
}

/** Elian, a level 1 Dwarf Cleric, with the weapons and skill proficiencies given. */
function clericSheet(weapons: string[], skillProficiencies?: Record<string, string[]>) {
  return levelOneSheet({
    identity: { name: 'Elian', className: 'Cleric', species: 'Dwarf', background: 'Acolyte' },
    abilities: {
      strength: 14,
      dexterity: 8,
      constitution: 14,
      intelligence: 10,
      wisdom: 17,
      charisma: 12
    },
    weapons,
    armor: 'chain_shirt',
    shield: 'shield',
    ...(skillProficiencies ? { skillProficiencies } : {}),
    preparedSpells: ['bless']
  });
}

/** Rowan, a level 1 Human Fighter with the weapons given. */
const fighterSheet = (weapons: string[]) =>
  levelOneSheet({
    identity: { name: 'Rowan', className: 'Fighter', species: 'Human', background: 'Soldier' },
    abilities: {
      strength: 17,
      dexterity: 13,
      constitution: 15,
      intelligence: 8,
      wisdom: 12,
      charisma: 10
    },
    weapons,
    armor: 'chain_mail',
    shield: null,
    skillProficiencies: {
      class: ['perception', 'survival'],
      background: ['athletics', 'intimidation']
    },
    preparedSpells: []
  });

/**
 * Stores a character the way an earlier version of the `srd5e_v1` provider left it: its sheet, the
 * derived cache that version wrote, and a derived state compiled by that version.
 */
function storeCharacter(
  drizzle: ReturnType<typeof drizzleDatabaseOn>,
  stored: {
    id: string;
    moduleSheet: Record<string, unknown>;
    providerVersion: string;
    derivedCache: Record<string, unknown>;
  }
) {
  new DrizzleCharacterRepository(drizzle).upsert({
    id: stored.id,
    campaignId,
    systemModuleId: 'srd5e-basic',
    systemModuleVersion: '1.0.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: stored.moduleSheet,
    derivedCache: stored.derivedCache
  });
  new DrizzleCharacterDerivedStateRepository(drizzle).upsert({
    characterId: stored.id,
    advancementState: { tracks: [] },
    document: {
      providerId: 'srd5e_v1',
      providerVersion: stored.providerVersion,
      sourceSheetVersion: 1,
      compiledAt: '2026-11-29T12:00:00.000Z',
      outputs: []
    }
  });
}

/**
 * A data directory with an `srd5e-basic` campaign and a Cleric stored the way an earlier version
 * of the `srd5e_v1` provider left it, with a sheet without skill proficiencies.
 */
async function seedStoredCleric(
  dataDir: string,
  stored: { providerVersion: string; derivedCache: Record<string, unknown> }
) {
  const drizzle = await seedCampaign(dataDir);

  storeCharacter(drizzle, {
    id: characterId,
    moduleSheet: clericSheet(['mace']),
    providerVersion: stored.providerVersion,
    derivedCache: { displayName: 'Elian', summary: ['Cleric'], ...stored.derivedCache }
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
  it('opens the session when a character cannot be compiled again, keeping its stored state and logging why', async () => {
    const dataDir = await createTempDir();
    const drizzle = await seedCampaign(dataDir);
    const fighterId = 'pc_fighter_2';
    // `srd5e-basic` has no longsword, but a stored sheet may name one.
    storeCharacter(drizzle, {
      id: characterId,
      moduleSheet: clericSheet(['mace', 'longsword'], {
        class: ['medicine', 'persuasion'],
        background: ['insight', 'religion']
      }),
      providerVersion: '2',
      derivedCache: { displayName: 'Elian', ...VERSION_TWO_CACHE }
    });
    storeCharacter(drizzle, {
      id: fighterId,
      moduleSheet: fighterSheet(['greatsword']),
      providerVersion: '2',
      derivedCache: { displayName: 'Rowan', attacks: { default: { hitBonus: 5 } } }
    });
    const characters = new DrizzleCharacterRepository(drizzle);
    const derivedStates = new DrizzleCharacterDerivedStateRepository(drizzle);
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, campaignId, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    // The Fighter is compiled again; the Cleric keeps what version 2 stored.
    expect(derivedStates.get(fighterId)?.document.providerVersion).toBe('3');
    expect(characters.get(fighterId)?.derivedCache).toMatchObject({
      attacks: { greatsword: { hitBonus: 5 } }
    });
    expect(derivedStates.get(characterId)?.document.providerVersion).toBe('2');
    expect(characters.get(characterId)?.derivedCache).toEqual({
      displayName: 'Elian',
      ...VERSION_TWO_CACHE
    });
    // The owner audit names the character, the provider and why.
    expect(await session.getAudit()).toContainEqual(
      expect.objectContaining({
        kind: 'derived_state_compile_failed',
        visibility: 'owner_audit',
        turnId: null,
        payload: {
          characterId,
          characterName: 'Elian',
          providerId: 'srd5e_v1',
          providerVersion: '3',
          error: `The module's compendium has no item "longsword"`,
          kept: ['derived_state', 'runtime_state']
        }
      })
    );

    // A reload compiles the sheet on purpose, so it fails, naming the character, until the sheet
    // is fixed.
    const exported = await session.characters.exportFirst();
    if (!exported.ok) {
      throw new Error('Expected the Cleric to export');
    }
    await expect(session.characters.reloadFirst()).rejects.toThrow(
      `Character "Elian" (${characterId}) cannot be compiled by advancement provider srd5e_v1: The module's compendium has no item "longsword"`
    );
    const sheet = z
      .looseObject({
        mechanics: z.looseObject({ equipped: z.looseObject({ weapons: z.array(z.string()) }) })
      })
      .parse(YAML.parse(await fs.readFile(exported.value.filePath, 'utf8')));
    sheet.mechanics.equipped.weapons = ['mace'];
    await fs.writeFile(exported.value.filePath, YAML.stringify(sheet), 'utf8');

    await expect(session.characters.reloadFirst()).resolves.toEqual({
      ok: true,
      value: {
        characterId,
        displayName: 'Elian',
        itemsMovedToCarried: [],
        removedPreparedPowers: []
      }
    });
    expect(derivedStates.get(characterId)?.document.providerVersion).toBe('3');
    expect(characters.get(characterId)?.derivedCache).toMatchObject({
      attacks: { mace: { hitBonus: 4 } }
    });
    expect(characters.get(characterId)?.derivedCache).not.toHaveProperty('attacks.default');
    await session.close();
  });
  it('keeps the runtime state of a character it cannot compile, and a reload of the fixed sheet keeps it too', async () => {
    const dataDir = await createTempDir();
    const drizzle = await seedCampaign(dataDir);
    const fighterId = 'pc_fighter_1';
    const fighter = { kind: 'character' as const, id: fighterId };
    const resources = new DrizzleRuntimeSubjectResourceRepository(drizzle);
    const secondWind = () => {
      const row = resources.get(fighter, 'second_wind');

      return row && { currentValue: row.currentValue, maxValue: row.maxValue };
    };
    // Version 2 wrote the Fighter's Second Wind uses as `resources.secondWindMax`; version 3's
    // resources read `resources.featureUses.second_wind`.
    storeCharacter(drizzle, {
      id: fighterId,
      moduleSheet: fighterSheet(['greatsword', 'longsword']),
      providerVersion: '2',
      derivedCache: {
        displayName: 'Rowan',
        resources: { hitDiceMax: 1, secondWindMax: 2, actionSurgeMax: 0 },
        attacks: { default: { hitBonus: 5 } }
      }
    });
    resources.upsert({
      subject: fighter,
      resourceId: 'second_wind',
      currentValue: 1,
      maxValue: 2,
      visibility: 'public'
    });
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, campaignId, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    // The startup neither compiles nor reconciles the Fighter: one use of two stays spent.
    expect(secondWind()).toEqual({ currentValue: 1, maxValue: 2 });
    expect(session.listEvents(100).map((event) => event.kind)).not.toContain(
      'character_state_reconciled'
    );

    const exported = await session.characters.exportFirst();
    if (!exported.ok) {
      throw new Error('Expected the Fighter to export');
    }
    const sheet = z
      .looseObject({
        mechanics: z.looseObject({ equipped: z.looseObject({ weapons: z.array(z.string()) }) })
      })
      .parse(YAML.parse(await fs.readFile(exported.value.filePath, 'utf8')));
    sheet.mechanics.equipped.weapons = ['greatsword'];
    await fs.writeFile(exported.value.filePath, YAML.stringify(sheet), 'utf8');
    await session.characters.reloadFirst();

    // Compiled as version 3, the Fighter has two uses at most, and the spent one stays spent.
    expect(
      new DrizzleCharacterDerivedStateRepository(drizzle).get(fighterId)?.document.providerVersion
    ).toBe('3');
    expect(secondWind()).toEqual({ currentValue: 1, maxValue: 2 });
    await session.close();
  });
});
