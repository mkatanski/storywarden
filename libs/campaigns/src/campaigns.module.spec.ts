import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { DatabaseModule, DatabaseOptions } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { EventLogRepository } from '@storywarden/audit';
import { CombatantRemoval } from '@storywarden/characters';
import {
  CharactersPortsModule,
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { CampaignsModule } from './campaigns.module';
import { DraftPolicyVersionCommand } from './application/commands/draft-policy-version.command';
import { SaveCheckpointCommand } from './application/commands/save-checkpoint.command';
import { WriteCampaignDraftCommand } from './application/commands/write-campaign-draft.command';
import { CampaignRepository } from './application/ports/campaign.repository';
import { CanonRepository } from './application/ports/canon.repository';
import { CheckpointRepository } from './application/ports/checkpoint.repository';
import { PolicyVersionRepository } from './application/ports/policy-version.repository';
import { SessionRepository } from './application/ports/session.repository';
import { DiffPolicyVersionsQuery } from './application/queries/diff-policy-versions.query';
import { CampaignPolicyFiles } from './application/ports/campaign-policy-files.port';
import { FileSystemCampaignPolicyFiles } from './infrastructure/file-system-campaign-policy-files';
import { DrizzleCampaignRepository } from './infrastructure/persistence/drizzle-campaign.repository';
import { DrizzleCanonRepository } from './infrastructure/persistence/drizzle-canon.repository';
import { DrizzleCheckpointRepository } from './infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzlePolicyVersionRepository } from './infrastructure/persistence/drizzle-policy-version.repository';
import { DrizzleSessionRepository } from './infrastructure/persistence/drizzle-session.repository';
import { SceneTools } from './presenters/mcp/scene.tools';

/**
 * A provider outside `CampaignsModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class CampaignsConsumer {
  constructor(
    readonly campaigns: CampaignRepository,
    readonly canon: CanonRepository,
    readonly sessions: SessionRepository,
    readonly policyVersions: PolicyVersionRepository,
    readonly policyFiles: CampaignPolicyFiles,
    readonly checkpoints: CheckpointRepository,
    readonly sceneTools: SceneTools
  ) {}
}

/** Combat implements the port that `CharactersModule` injects; no character here is in combat. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const openModules: TestingModule[] = [];
const tempDirs: string[] = [];

/**
 * The module on a database in a data directory of its own, where the policy files go, with the
 * buses of `CqrsModule`, initialized so they know the module's handlers.
 */
async function compileCampaignsModule() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'campaigns-module-'));
  tempDirs.push(dataDir);
  const moduleRef = await Test.createTestingModule({
    imports: [
      // The root module's buses: the campaigns and characters handlers register on them, and the
      // rules tools of the imported `RulesModule` inject them.
      CqrsModule.forRoot(),
      DatabaseModule.forRootAsync({
        useFactory: () => new DatabaseOptions(path.join(dataDir, 'storywarden.sqlite'))
      }),
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(charactersSystem()),
        advancementProviders: new StaticAdvancementProviders(),
        rulesLookups: new StaticCharacterRulesLookups(),
        combatantRemoval: new NoCombatants()
      }),
      // The rules tools of `CharactersModule`'s `RulesModule` read each pinned module's rules pack.
      CampaignsModule
    ],
    providers: [CampaignsConsumer]
  }).compile();
  openModules.push(moduleRef);
  await moduleRef.init();
  return { moduleRef, dataDir };
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('CampaignsModule', () => {
  it('exports each repository port, bound to its Drizzle adapter, and its tools', async () => {
    const consumer = (await compileCampaignsModule()).moduleRef.get(CampaignsConsumer);

    expect(consumer.campaigns).toBeInstanceOf(DrizzleCampaignRepository);
    expect(consumer.canon).toBeInstanceOf(DrizzleCanonRepository);
    expect(consumer.sessions).toBeInstanceOf(DrizzleSessionRepository);
    expect(consumer.policyVersions).toBeInstanceOf(DrizzlePolicyVersionRepository);
    expect(consumer.policyFiles).toBeInstanceOf(FileSystemCampaignPolicyFiles);
    expect(consumer.checkpoints).toBeInstanceOf(DrizzleCheckpointRepository);
    expect(consumer.sceneTools).toBeInstanceOf(SceneTools);
  });

  it("plays one campaign's policy, draft and checkpoint through its handlers and tools", async () => {
    const { moduleRef, dataDir } = await compileCampaignsModule();
    const consumer = moduleRef.get(CampaignsConsumer);
    const commandBus = moduleRef.get(CommandBus);
    const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
    const campaignId = consumer.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
    const sessionId = consumer.sessions.create({ campaignId, title: 'Session 1' });
    const session: SessionContext = { campaignId, system, sessionId };

    consumer.policyFiles.ensureDefault(campaignId, { locale: 'en', version: 1 });
    const draft = await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none')
    );
    const drafted = await commandBus.execute(
      new WriteCampaignDraftCommand({
        rootDir: path.join(dataDir, 'drafts'),
        draft: { slug: 'bell-of-tides', title: 'The Bell of Tides', synopsis: 'Below.' },
        promoteToCampaignId: campaignId
      })
    );
    const checkpointId = await commandBus.execute(new SaveCheckpointCommand(session, 'camp'));

    expect(draft.version).toBe(2);
    await expect(
      moduleRef.get(QueryBus).execute(new DiffPolicyVersionsQuery(session, 1, 2))
    ).resolves.toEqual([{ path: 'tone.npcWarmth', from: 'neutral', to: 'warm' }]);
    expect(consumer.policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ version: 1, status: 'active' }),
      expect.objectContaining({ version: 2, status: 'draft' })
    ]);
    expect(consumer.canon.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ id: drafted.canonEntryId, kind: 'campaign_draft' })
    ]);
    expect(consumer.checkpoints.load(campaignId, checkpointId)).toEqual(
      expect.objectContaining({ party: [], recap: '' })
    );
    expect(
      moduleRef
        .get<EventLogRepository>(EventLogRepository)
        .listRecent(sessionId)
        .map((event) => event.kind)
    ).toEqual(['checkpoint_saved', 'policy_change']);
    await expect(
      createToolRegistry([consumer.sceneTools], { turnContextAvailable: true })
        .bind(session)
        .execute('load_checkpoint', { checkpointId })
    ).resolves.toEqual({ checkpoint: expect.objectContaining({ party: [], recap: '' }) });
  });
});
