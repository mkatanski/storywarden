import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { AgentRuntime, AiModule, CodexRuntime } from '@storywarden/core/ai';
import { AppConfig } from '@storywarden/core/config';
import { DatabaseOptions, GameDatabase, TransactionRunner } from '@storywarden/core/database';
import { createScriptedAgentRuntime, seedCampaign, seedSession } from '@storywarden/core/testing';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { RulesRepository } from '@storywarden/rules';
import {
  AdvancementProviders,
  CharacterRulesLookups,
  CharacterService,
  CharactersSystemSource,
  CombatantRemoval
} from '@storywarden/characters';
import { StaticCharacterRulesLookups } from '@storywarden/characters/testing';
import { CampaignRepository, CheckpointService, PolicyService } from '@storywarden/campaigns';
import { ChecksService, ChecksSystemSource } from '@storywarden/checks';
import { CombatantRemover, CombatService, CombatSystemSource } from '@storywarden/combat';
import {
  BuiltInAdvancementProviders,
  GameSystemRegistry,
  RegistryCharacterRulesLookups,
  RegistryCharactersSystemSource,
  RegistryChecksSystemSource,
  RegistryCombatSystemSource,
  RegistryNarrativeSystemSource
} from '@storywarden/game-systems';
import { NarrativeStateService, NarrativeSystemSource } from '@storywarden/narrative';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { createPlayApplication } from './play-application';
import type { PlayModuleOptions } from './play.module';

const tempDirs: string[] = [];
const openApps: INestApplicationContext[] = [];

async function createTempDir() {
  const dir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'codex-dm-play-module-'));
  tempDirs.push(dir);
  return dir;
}

/** The context of `PlayModule` on the repository's `systems/`, closed after the test. */
async function create(options: Omit<PlayModuleOptions, 'systemsRoot'>) {
  const app = await createPlayApplication({ ...options, systemsRoot: REPO_SYSTEMS_ROOT });
  openApps.push(app);
  return app;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await Promise.all(
    tempDirs.splice(0).map((dir) => fsPromises.rm(dir, { recursive: true, force: true }))
  );
});

describe('PlayModule', () => {
  it('provides the configuration, the database, its transaction runner and the agent runtime', async () => {
    const dataDir = await createTempDir();
    const app = await create({ env: { CODEX_DM_DATA_DIR: dataDir, OPENAI_MODEL: 'gpt-test' } });

    expect(app.get<AppConfig>(AppConfig).dataDir).toBe(dataDir);
    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(
      path.join(dataDir, 'codex-dm.sqlite')
    );
    expect(app.get<GameDatabase>(GameDatabase).connection.open).toBe(true);
    expect(app.get<TransactionRunner>(TransactionRunner).run(() => 'done')).toBe('done');
    expect(app.get<AgentRuntime>(AgentRuntime)).toBeInstanceOf(CodexRuntime);
    expect(app.get<AgentRuntime>(AgentRuntime).description.model).toBe('gpt-test');
  });

  it('provides the audit and rules repositories on the one connection', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const { connection } = app.get<GameDatabase>(GameDatabase);
    const sessionId = seedSession(connection, { campaignId: seedCampaign(connection) });
    const turn = app.get<TurnRepository>(TurnRepository).start({ sessionId, policyVersionId: 1 });
    const eventLog = app.get<EventLogRepository>(EventLogRepository);
    const rules = app.get<RulesRepository>(RulesRepository);

    eventLog.append(sessionId, 'rules_lookup', { query: 'stealth' }, 'public', { turnId: turn.id });
    rules.indexPack({
      id: 'demo@0.1.0',
      system: 'demo',
      version: '0.1.0',
      sections: [{ id: 'stealth', title: 'Stealth', text: 'Roll stealth when sneaking.' }]
    });

    expect(eventLog.listRecent(sessionId)).toEqual([
      expect.objectContaining({ kind: 'rules_lookup', turnId: turn.id, policyVersionId: 1 })
    ]);
    expect(rules.search('stealth', { packId: 'demo@0.1.0' })).toHaveLength(1);
  });

  it('provides the game systems registry on its systems root, and binds the advancement providers port', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const builtIn = app.get<BuiltInAdvancementProviders>(BuiltInAdvancementProviders);

    expect(app.get<AdvancementProviders>(AdvancementProviders)).toBe(builtIn);
    expect(
      app
        .get<GameSystemRegistry>(GameSystemRegistry)
        .get({ systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' })
    ).toMatchObject({ id: 'example-fantasy', version: '0.2.0' });
  });

  it('provides the characters services, with their system source on the registry and their combatant removal on combat', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const systems = app.get<CharactersSystemSource>(CharactersSystemSource);
    const combatantRemoval = app.get<CombatantRemoval>(CombatantRemoval);

    expect(systems).toBeInstanceOf(RegistryCharactersSystemSource);
    expect(systems.get(pin)).toBe(app.get<GameSystemRegistry>(GameSystemRegistry).get(pin));
    expect(combatantRemoval).toBeInstanceOf(CombatantRemoval);
    expect(combatantRemoval).toBe(app.get(CombatantRemover));
    expect(
      combatantRemoval.removeSubjectCombatants('missing-encounter', { kind: 'character', id: 'pc' })
    ).toEqual([]);
    expect(app.get(CharacterService)).toBeInstanceOf(CharacterService);
  });

  it("binds the character rules lookups to the registry's, or to the lookups it is given", async () => {
    const dataDir = await createTempDir();
    const dnd5eBasic = { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' };
    const served = await create({ env: { CODEX_DM_DATA_DIR: dataDir } });
    const given = new StaticCharacterRulesLookups();
    const replaced = await create({
      env: {},
      dataFile: path.join(dataDir, 'replaced.sqlite'),
      characterRulesLookups: given
    });
    const rulesLookups = served.get<CharacterRulesLookups>(CharacterRulesLookups);

    expect(rulesLookups).toBeInstanceOf(RegistryCharacterRulesLookups);
    expect(rulesLookups.advancementDerivedStateLookup(dnd5eBasic)).toBeDefined();
    expect(replaced.get<CharacterRulesLookups>(CharacterRulesLookups)).toBe(given);
  });

  it('provides the campaigns and narrative services, with the narrative system source on the registry', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const systems = app.get<NarrativeSystemSource>(NarrativeSystemSource);
    const campaigns = app.get<CampaignRepository>(CampaignRepository);
    const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo', ...pin });

    expect(systems).toBeInstanceOf(RegistryNarrativeSystemSource);
    expect(systems.get(pin)).toBe(app.get<GameSystemRegistry>(GameSystemRegistry).get(pin));
    expect(campaigns.get(campaignId)).toMatchObject({ id: campaignId, ...pin });
    expect(app.get(PolicyService)).toBeInstanceOf(PolicyService);
    expect(app.get(CheckpointService)).toBeInstanceOf(CheckpointService);
    expect(
      app.get(NarrativeStateService).registerNarrativeRef(
        { campaignId, system: pin },
        {
          refKind: 'npc',
          refId: 'seer',
          displayName: 'The Seer'
        }
      )
    ).toMatchObject({ campaignId, refId: 'seer', status: 'active' });
  });

  it('provides the combat and checks services, with their system sources on the registry', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const { connection } = app.get<GameDatabase>(GameDatabase);
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const loaded = app.get<GameSystemRegistry>(GameSystemRegistry).get(pin);
    const combatSystems = app.get<CombatSystemSource>(CombatSystemSource);
    const checksSystems = app.get<ChecksSystemSource>(ChecksSystemSource);
    const campaignId = seedCampaign(connection);
    const sessionId = seedSession(connection, { campaignId });

    expect(combatSystems).toBeInstanceOf(RegistryCombatSystemSource);
    expect(combatSystems.get(pin)).toBe(loaded);
    expect(checksSystems).toBeInstanceOf(RegistryChecksSystemSource);
    expect(checksSystems.get(pin)).toBe(loaded);
    expect(app.get(ChecksService)).toBeInstanceOf(ChecksService);
    expect(
      app.get(CombatService).getCombatState({ campaignId, system: pin, sessionId })
    ).toMatchObject({ activeEncounter: null, activeTravel: null, activeRest: null });
  });

  it('opens the database file and serves the agent runtime it is given', async () => {
    const dataFile = path.join(await createTempDir(), 'elsewhere.sqlite');
    const { runtime } = createScriptedAgentRuntime();
    const app = await create({ env: {}, dataFile, agentRuntime: runtime });

    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(dataFile);
    expect(fs.existsSync(dataFile)).toBe(true);
    expect(app.get<AgentRuntime>(AgentRuntime)).toBe(runtime);
  });

  it('fails with the configuration error and opens no database for an invalid environment', async () => {
    const dataDir = await createTempDir();

    await expect(
      createPlayApplication({
        env: { CODEX_DM_DATA_DIR: dataDir, CODEX_DM_PROVIDER: 'openai_api' },
        systemsRoot: REPO_SYSTEMS_ROOT
      })
    ).rejects.toThrow('OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api');
    expect(fs.existsSync(path.join(dataDir, 'codex-dm.sqlite'))).toBe(false);
  });

  it('opens no database when building the agent runtime fails', async () => {
    const dataDir = await createTempDir();

    vi.spyOn(AiModule, 'forRoot').mockReturnValueOnce({
      module: AiModule,
      providers: [
        {
          provide: AgentRuntime,
          useFactory: () => {
            throw new Error('provider unavailable');
          }
        }
      ],
      exports: [AgentRuntime]
    });

    await expect(
      createPlayApplication({ env: { CODEX_DM_DATA_DIR: dataDir }, systemsRoot: REPO_SYSTEMS_ROOT })
    ).rejects.toThrow('provider unavailable');
    expect(fs.existsSync(path.join(dataDir, 'codex-dm.sqlite'))).toBe(false);
  });
});
