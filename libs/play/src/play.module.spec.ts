import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Injectable, type INestApplicationContext } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { AgentRuntime, AiModule } from '@storywarden/core/ai';
import { AppConfig } from '@storywarden/core/config';
import { DatabaseOptions, GameDatabase, TransactionRunner } from '@storywarden/core/database';
import { createScriptedAgentRuntime, seedCampaign, seedSession } from '@storywarden/core/testing';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { RulesRepository } from '@storywarden/rules';
import {
  AdvancementProviders,
  CharacterRulesLookups,
  CharacterStateProjectionService,
  CharactersSystemSource,
  CombatantRemoval,
  SessionEncounters
} from '@storywarden/characters';
import { StaticCharacterRulesLookups } from '@storywarden/characters/testing';
import {
  CampaignRepository,
  GetCampaignQuery,
  SaveCheckpointCommand
} from '@storywarden/campaigns';
import { ChecksSystemSource, ResolveCheckCommand } from '@storywarden/checks';
import {
  CombatantRemover,
  CombatSessionEncounters,
  CombatSystemSource,
  GetCombatStateQuery
} from '@storywarden/combat';
import {
  BuiltInAdvancementProviders,
  GameSystemRegistry,
  GameSystemsOptions,
  RegistryCharacterRulesLookups,
  RegistryCharactersSystemSource,
  RegistryChecksSystemSource,
  RegistryCombatSystemSource,
  RegistryNarrativeSystemSource,
  RegistryRulesSystemSource
} from '@storywarden/game-systems';
import { NarrativeSystemSource, RegisterNarrativeRefCommand } from '@storywarden/narrative';
import { RulesSystemSource } from '@storywarden/rules';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { CharacterHandles } from './application/characters/campaign-characters';
import { BeginGmTurnHandler } from './application/commands/begin-gm-turn.handler';
import { BeginSessionOpeningHandler } from './application/commands/begin-session-opening.handler';
import { BeginSessionWrapUpHandler } from './application/commands/begin-session-wrap-up.handler';
import { CompleteGmTurnHandler } from './application/commands/complete-gm-turn.handler';
import { DraftCampaignHandler } from './application/commands/draft-campaign.handler';
import { FailGmTurnHandler } from './application/commands/fail-gm-turn.handler';
import { FailSessionOpeningHandler } from './application/commands/fail-session-opening.handler';
import { FailSessionWrapUpHandler } from './application/commands/fail-session-wrap-up.handler';
import { SubmitCampaignDraftHandler } from './application/commands/submit-campaign-draft.handler';
import { NarrateOpeningHandler } from './application/commands/narrate-opening.handler';
import { OpenExternalGmSessionHandler } from './application/commands/open-external-gm-session.handler';
import { OpenImplicitTurnHandler } from './application/commands/open-implicit-turn.handler';
import { OpenLiveSessionHandler } from './application/commands/open-live-session.handler';
import { PlayTurnHandler } from './application/commands/play-turn.handler';
import { RecordSessionOpeningHandler } from './application/commands/record-session-opening.handler';
import { RecordSessionWrapUpHandler } from './application/commands/record-session-wrap-up.handler';
import { WrapUpSessionHandler } from './application/commands/wrap-up-session.handler';
import { LiveSessionRuntimes } from './application/live-session/live-session-runtimes';
import { LiveSessions } from './application/live-session/live-sessions';
import { SessionHandles } from './application/live-session/session-handle';
import { SessionStartup } from './application/live-session/session-startup';
import { TurnChanges } from './application/live-session/turn-changes';
import { PromptBundles } from './application/ports/prompt-bundles.port';
import { ExplainTurnHandler } from './application/queries/explain-turn.handler';
import { GetCampaignDraftBriefHandler } from './application/queries/get-campaign-draft-brief.handler';
import { GetLifecycleContextHandler } from './application/queries/get-lifecycle-context.handler';
import { GetOpeningKindHandler } from './application/queries/get-opening-kind.handler';
import { GetRuntimeResourcesHandler } from './application/queries/get-runtime-resources.handler';
import { GetTurnContextHandler } from './application/queries/get-turn-context.handler';
import { StorywardenService } from './application/storywarden/storywarden.service';
import { ExternalGmToolRegistries } from './application/tool-server/external-gm-tool-registries';
import { ToolRegistries } from './application/tool-server/tool-registries';
import { FileSystemPromptBundles } from './infrastructure/file-system-prompt-bundles';
import { HOST_TOOL_PROVIDERS } from './presenters/mcp/host-tool-providers';
import { HostToolRegistries } from './presenters/mcp/host-tool-registries';
import { createPlayApplication } from './testing/play-application';
import { PlayModule, type PlayModuleOptions } from './play.module';

/**
 * A provider outside `PlayModule` that injects every provider the module exports, as the MCP
 * server's root module does: only an importer proves the exports.
 */
@Injectable()
class PlayConsumer {
  constructor(readonly hostToolRegistries: HostToolRegistries) {}
}

const tempDirs: string[] = [];
const openApps: (INestApplicationContext | TestingModule)[] = [];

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
    const app = await create({
      env: {
        CODEX_DM_DATA_DIR: dataDir,
        CODEX_DM_PROVIDER: 'openai_api',
        OPENAI_API_KEY: 'sk-test',
        OPENAI_MODEL: 'gpt-test'
      }
    });

    expect(app.get<AppConfig>(AppConfig).ai?.model).toBe('gpt-test');
    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(
      path.join(dataDir, 'codex-dm.sqlite')
    );
    expect(app.get<GameDatabase>(GameDatabase).connection.isOpen).toBe(true);
    expect(app.get<TransactionRunner>(TransactionRunner).run(() => 'done')).toBe('done');
    expect(app.get<AgentRuntime>(AgentRuntime).description).toEqual({
      provider: 'openai',
      model: 'gpt-test'
    });
  });

  it('provides the audit and rules repositories on the one connection', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const { connection } = app.get<GameDatabase>(GameDatabase);
    const sessionId = seedSession(connection, { campaignId: seedCampaign(connection) });
    const turn = app.get<TurnRepository>(TurnRepository).start({ sessionId, policyVersionId: 1 });
    const eventLog = app.get<EventLogRepository>(EventLogRepository);
    const rules = app.get<RulesRepository>(RulesRepository);

    eventLog.append(
      sessionId,
      'rules_lookup',
      { query: 'stealth' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );
    rules.indexPack({
      id: 'demo@0.1.0',
      system: 'demo',
      version: '0.1.0',
      sections: [{ id: 'stealth', title: 'Stealth', text: 'Roll stealth when sneaking.' }]
    });

    expect(eventLog.listRecent(sessionId)).toEqual([
      expect.objectContaining({ kind: 'rules_lookup', turnId: turn.id, policyVersionId: 1 })
    ]);
    expect(rules.search({ packId: 'demo@0.1.0', term: 'stealth' })).toHaveLength(1);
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
    expect(app.get<GameSystemsOptions>(GameSystemsOptions).systemsRoot).toBe(REPO_SYSTEMS_ROOT);
  });

  it('starts without an AI provider, with an agent runtime that rejects every run', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const runtime = app.get<AgentRuntime>(AgentRuntime);

    expect(app.get<AppConfig>(AppConfig).ai).toBeUndefined();
    await expect(
      runtime.openSession({ instructions: 'GM rules', toolAccess: { tools: [] } }).run('Hello.')
    ).rejects.toThrow('CODEX_DM_PROVIDER is not set');
  });

  it('provides the characters services, with their system source on the registry and their combatant removal and session encounters on combat', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const systems = app.get<CharactersSystemSource>(CharactersSystemSource);
    const combatantRemoval = app.get<CombatantRemoval>(CombatantRemoval);

    expect(systems).toBeInstanceOf(RegistryCharactersSystemSource);
    expect(systems.get(pin)).toBe(app.get<GameSystemRegistry>(GameSystemRegistry).get(pin));
    expect(combatantRemoval).toBeInstanceOf(CombatantRemoval);
    expect(combatantRemoval).toBe(app.get(CombatantRemover));
    expect(
      combatantRemoval.removeSubjectCombatants(
        { campaignId: 'campaign_1', system: pin, sessionId: 'session_1' },
        undefined,
        'missing-encounter',
        { kind: 'character', id: 'pc' }
      )
    ).toEqual([]);
    expect(app.get<SessionEncounters>(SessionEncounters)).toBe(app.get(CombatSessionEncounters));
    expect(app.get(CharacterStateProjectionService)).toBeInstanceOf(
      CharacterStateProjectionService
    );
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

  it('provides the campaigns and narrative handlers, with the narrative system source on the registry', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const systems = app.get<NarrativeSystemSource>(NarrativeSystemSource);
    const campaigns = app.get<CampaignRepository>(CampaignRepository);
    const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo', ...pin });

    expect(systems).toBeInstanceOf(RegistryNarrativeSystemSource);
    expect(systems.get(pin)).toBe(app.get<GameSystemRegistry>(GameSystemRegistry).get(pin));
    expect(campaigns.get(campaignId)).toMatchObject({ id: campaignId, ...pin });
    await expect(app.get(QueryBus).execute(new GetCampaignQuery(campaignId))).resolves.toEqual(
      campaigns.get(campaignId)
    );
    await expect(
      app
        .get(CommandBus)
        .execute(
          new SaveCheckpointCommand({ campaignId, system: pin, sessionId: 'missing' }, 'camp')
        )
    ).rejects.toThrow('Missing session: missing');
    await expect(
      app.get(CommandBus).execute(
        new RegisterNarrativeRefCommand(
          {
            campaignId,
            system: pin,
            sessionId: seedSession(app.get<GameDatabase>(GameDatabase).connection, { campaignId })
          },
          {
            refKind: 'npc',
            refId: 'seer',
            displayName: 'The Seer'
          }
        )
      )
    ).resolves.toMatchObject({ campaignId, refId: 'seer', status: 'active' });
  });

  it('provides the combat state query and the check commands, with their system sources on the registry', async () => {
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
    await expect(
      app.get(CommandBus).execute(
        new ResolveCheckCommand(
          { campaignId, system: pin, sessionId },
          {
            profileId: 'nope',
            actorSubject: { kind: 'character', id: 'pc-1' },
            actor: { source: 'rolled', seed: 7 },
            target: { kind: 'dc', value: 12, visibility: 'public' }
          }
        )
      )
    ).rejects.toThrow('Resolution profile not found: nope');
    await expect(
      app.get(QueryBus).execute(new GetCombatStateQuery({ campaignId, system: pin, sessionId }))
    ).resolves.toMatchObject({ activeEncounter: null, activeTravel: null, activeRest: null });
  });

  it('provides the rules tools their system source on the registry', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const systems = app.get<RulesSystemSource>(RulesSystemSource);

    expect(systems).toBeInstanceOf(RegistryRulesSystemSource);
    expect(systems.get(pin)).toBe(app.get<GameSystemRegistry>(GameSystemRegistry).get(pin));
  });

  it("provides play's own use cases and handlers, and binds its prompt bundles to the file system", async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });

    expect(app.get<PromptBundles>(PromptBundles)).toBeInstanceOf(FileSystemPromptBundles);
    for (const provider of [
      ToolRegistries,
      SessionStartup,
      CharacterHandles,
      LiveSessionRuntimes,
      SessionHandles,
      LiveSessions,
      StorywardenService,
      OpenLiveSessionHandler,
      NarrateOpeningHandler,
      PlayTurnHandler,
      WrapUpSessionHandler,
      DraftCampaignHandler,
      SubmitCampaignDraftHandler,
      ExplainTurnHandler,
      GetRuntimeResourcesHandler,
      GetTurnContextHandler,
      GetLifecycleContextHandler,
      GetOpeningKindHandler,
      TurnChanges,
      BeginGmTurnHandler,
      CompleteGmTurnHandler,
      FailGmTurnHandler,
      OpenImplicitTurnHandler,
      BeginSessionOpeningHandler,
      RecordSessionOpeningHandler,
      FailSessionOpeningHandler,
      BeginSessionWrapUpHandler,
      RecordSessionWrapUpHandler,
      FailSessionWrapUpHandler,
      ExternalGmToolRegistries,
      GetCampaignDraftBriefHandler,
      OpenExternalGmSessionHandler,
      ...HOST_TOOL_PROVIDERS,
      HostToolRegistries
    ]) {
      expect(app.get<object>(provider)).toBeInstanceOf(provider);
    }
    expect(
      app
        .get(ToolRegistries)
        .create({ turnContextAvailable: true })
        .tools.map((tool) => tool.name)
    ).toHaveLength(57);
  });

  it('exports the host tool registries to the module that imports it', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        PlayModule.forRoot({
          env: { CODEX_DM_DATA_DIR: await createTempDir() },
          systemsRoot: REPO_SYSTEMS_ROOT
        })
      ],
      providers: [PlayConsumer]
    }).compile();
    openApps.push(moduleRef);
    const consumer = moduleRef.get(PlayConsumer);

    expect(consumer.hostToolRegistries).toBe(moduleRef.get(HostToolRegistries));
  });

  it("keeps the campaigns in the context's database file, on its one connection", async () => {
    const dataDir = await createTempDir();
    const app = await create({ env: { CODEX_DM_DATA_DIR: dataDir } });
    const campaigns = app.get<CampaignRepository>(CampaignRepository);
    const campaignId = campaigns.create({
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      name: 'Storage',
      playMode: 'solo'
    });
    const { connection } = app.get<GameDatabase>(GameDatabase);

    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(
      path.join(dataDir, 'codex-dm.sqlite')
    );
    expect(campaigns.get(campaignId)?.name).toBe('Storage');
    expect(connection.prepare('SELECT name FROM campaigns WHERE id = ?').get(campaignId)).toEqual({
      name: 'Storage'
    });
  });

  it("rolls back a failed transaction of the context's transaction runner", async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const campaigns = app.get<CampaignRepository>(CampaignRepository);
    let campaignId = '';

    expect(() =>
      app.get<TransactionRunner>(TransactionRunner).run(() => {
        campaignId = campaigns.create({
          systemModuleId: 'example-fantasy',
          systemModuleVersion: '0.2.0',
          name: 'Rolled back',
          playMode: 'solo'
        });
        throw new Error('abort');
      })
    ).toThrow('abort');

    expect(campaignId).not.toBe('');
    expect(campaigns.get(campaignId)).toBeNull();
  });

  it('closes its one connection when the context closes, and closing twice is safe', async () => {
    const app = await create({ env: { CODEX_DM_DATA_DIR: await createTempDir() } });
    const { connection } = app.get<GameDatabase>(GameDatabase);

    await app.close();

    expect(connection.isOpen).toBe(false);
    await expect(app.close()).resolves.toBeUndefined();
  });

  it('opens the database file and serves the agent runtime it is given', async () => {
    const dataFile = path.join(await createTempDir(), 'elsewhere.sqlite');
    const { runtime } = createScriptedAgentRuntime();
    const app = await create({ env: {}, dataFile, agentRuntime: runtime });

    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(dataFile);
    expect(fs.existsSync(dataFile)).toBe(true);
    expect(app.get<AgentRuntime>(AgentRuntime)).toBe(runtime);
  });

  it("opens the database in the data directory of the user's machine when nothing else names one", async () => {
    const homeDir = await createTempDir();
    const app = await create({ env: {}, machine: { platform: 'darwin', homeDir } });

    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(
      path.join(homeDir, 'Library/Application Support/Storywarden/codex-dm.sqlite')
    );
    expect(fs.existsSync(app.get<DatabaseOptions>(DatabaseOptions).file)).toBe(true);
  });

  it('prefers the data directory CODEX_DM_DATA_DIR names over the one of the machine', async () => {
    const dataDir = await createTempDir();
    const app = await create({
      env: { CODEX_DM_DATA_DIR: dataDir },
      machine: { platform: 'linux', homeDir: await createTempDir() }
    });

    expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(
      path.join(dataDir, 'codex-dm.sqlite')
    );
  });

  it('fails when neither a data file, CODEX_DM_DATA_DIR nor a machine names the data directory', async () => {
    await expect(
      createPlayApplication({ env: {}, systemsRoot: REPO_SYSTEMS_ROOT })
    ).rejects.toThrow(
      'CODEX_DM_DATA_DIR is not set, and without the platform and home folder there is no default data directory'
    );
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

  it('fails with the provider message and opens no database when it requires an AI provider and the environment names none', async () => {
    const dataDir = await createTempDir();

    await expect(
      createPlayApplication({
        env: { CODEX_DM_DATA_DIR: dataDir, OPENAI_API_KEY: 'sk-test' },
        systemsRoot: REPO_SYSTEMS_ROOT,
        requireAiProvider: true
      })
    ).rejects.toThrow(
      'CODEX_DM_PROVIDER is not set. Set it to the AI provider the GM runs on: anthropic_api (needs ANTHROPIC_API_KEY) or openai_api (needs OPENAI_API_KEY).'
    );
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
