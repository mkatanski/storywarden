import type {
  ActorsCampaignModule,
  ActorsModule,
  ActorsSessionModule
} from '#domains/actors/index.js';
import type { AuditModule } from '#domains/audit/index.js';
import type { CadenceSessionModule } from '#domains/cadence/index.js';
import type { CampaignModule } from '#domains/campaign/index.js';
import type {
  NarrativeCampaignModule,
  NarrativeModule,
  NarrativeSessionModule
} from '#domains/narrative/index.js';
import type { ResolutionCampaignModule } from '#domains/resolution/index.js';
import type { RulesModule } from '#domains/rules/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import * as areas from './areas.js';
import type { ToolContext, ToolEventMetadata } from './context.js';
import { createToolRegistry, type ToolRegistry } from './registry.js';

/** The session the tools module is built for: its campaign, pinned module and turn context. */
export type ToolsScope = {
  campaignId: string;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  rulesPackId: string;
  /** Whether a turn context is configured; gates `record_narrative_influence`. */
  turnContextAvailable: boolean;
  transaction: TransactionRunner;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => ToolEventMetadata | undefined;
  /** Saves a checkpoint of the session; the use case the `save_checkpoint` tool runs. */
  saveCheckpoint: (label: string) => Promise<string>;
};

/**
 * What the tools module receives: its scope, and every module of the app, campaign and session
 * scopes that a tool takes services from. A tool class picks its services from these.
 */
export type ToolsModuleDeps = {
  scope: ToolsScope;
  audit: AuditModule;
  rules: RulesModule;
  actors: ActorsModule;
  campaign: CampaignModule;
  narrative: NarrativeModule;
  actorsCampaign: ActorsCampaignModule;
  narrativeCampaign: NarrativeCampaignModule;
  resolutionCampaign: ResolutionCampaignModule;
  actorsSession: ActorsSessionModule;
  narrativeSession: NarrativeSessionModule;
  cadenceSession: CadenceSessionModule;
};

/** The one `ToolContext` of the session, for the areas that are not tool classes yet. */
function buildToolContext(deps: ToolsModuleDeps): ToolContext {
  const { scope, actorsCampaign } = deps;
  const { characterService } = actorsCampaign;

  return {
    campaignId: scope.campaignId,
    sessionId: scope.sessionId,
    systemModuleId: scope.systemModuleId,
    systemModuleVersion: scope.systemModuleVersion,
    rulesPackId: scope.rulesPackId,
    turnContextAvailable: scope.turnContextAvailable,
    transaction: scope.transaction,
    eventLog: deps.audit.eventLog,
    getEventMetadata: scope.getEventMetadata,
    characters: deps.actors.characters,
    effectRepo: deps.actors.runtimeSubjectEffects,
    resourceStateService: actorsCampaign.resourceStateService,
    effectStateService: actorsCampaign.effectStateService,
    recoveryService: actorsCampaign.recoveryService,
    ownedRuntimeCollections: actorsCampaign.ownedRuntimeCollections,
    entityInstantiation: actorsCampaign.entityInstantiation,
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId: scope.campaignId,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    reconciliationRecorder: deps.actorsSession.reconciliationRecorder,
    pendingNarrativeInfluences: deps.narrative.pendingNarrativeInfluences,
    narrativeInfluenceService: deps.narrativeSession.narrativeInfluenceService,
    narrativeStateService: deps.narrativeCampaign.narrativeStateService,
    rules: deps.rules.rules,
    listScopedCharacterSummaries: () => actorsCampaign.characterScope.listSummaries(),
    characterService,
    cadenceService: deps.cadenceSession.cadenceService,
    resolutionService: deps.resolutionCampaign.resolutionService
  };
}

/**
 * The tools at session scope. It builds each tool class with only the services its tools use,
 * and the registry over every tool in registration order, which is the order `tools/list` returns.
 * `tests/tools/tool-table.test.ts` pins that order; the `tools/list` snapshot sorts by name and
 * pins only the contracts. Every caller of the registry, the live session and the MCP server
 * process alike, gets it from here.
 *
 * Each area has one entry in the table, under a comment naming its file. The comments separate
 * the entries, so converting two neighboring areas in parallel never changes adjacent lines.
 */
export class ToolsModule {
  readonly registry: ToolRegistry;

  constructor(deps: ToolsModuleDeps) {
    this.registry = createToolRegistry(
      [
        // dice.ts
        new areas.DiceTools(),
        // rules.ts
        new areas.RulesTools({
          sessionId: deps.scope.sessionId,
          rulesPackId: deps.scope.rulesPackId,
          rules: deps.rules.rules,
          eventLog: deps.audit.eventLog
        }),
        // characters.ts
        new areas.CharacterTools({
          campaignId: deps.scope.campaignId,
          systemModuleId: deps.scope.systemModuleId,
          systemModuleVersion: deps.scope.systemModuleVersion,
          characters: deps.actors.characters,
          characterScope: deps.actorsCampaign.characterScope,
          characterService: deps.actorsCampaign.characterService,
          reconciliationRecorder: deps.actorsSession.reconciliationRecorder,
          transaction: deps.scope.transaction
        }),
        // scene.ts
        new areas.SceneTools({
          sessionId: deps.scope.sessionId,
          sessions: deps.campaign.sessions,
          eventLog: deps.audit.eventLog,
          checkpoints: deps.campaign.checkpoints,
          saveCheckpoint: deps.scope.saveCheckpoint
        }),
        // owned-items.ts
        new areas.OwnedItemTools({
          campaignId: deps.scope.campaignId,
          systemModuleId: deps.scope.systemModuleId,
          systemModuleVersion: deps.scope.systemModuleVersion,
          characters: deps.actors.characters,
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          ownedRuntimeCollections: deps.actorsCampaign.ownedRuntimeCollections,
          refreshCharacterProjection: ({ characterId }) =>
            deps.actorsCampaign.characterService.refreshCharacterProjection({
              campaignId: deps.scope.campaignId,
              characterId,
              trigger: 'runtime_collection_mutated'
            }),
          reconciliationRecorder: deps.actorsSession.reconciliationRecorder
        }),
        // powers.ts
        new areas.PowerTools({
          campaignId: deps.scope.campaignId,
          systemModuleId: deps.scope.systemModuleId,
          systemModuleVersion: deps.scope.systemModuleVersion,
          characters: deps.actors.characters,
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          ownedRuntimeCollections: deps.actorsCampaign.ownedRuntimeCollections,
          refreshCharacterProjection: ({ characterId }) =>
            deps.actorsCampaign.characterService.refreshCharacterProjection({
              campaignId: deps.scope.campaignId,
              characterId,
              trigger: 'runtime_collection_mutated'
            }),
          reconciliationRecorder: deps.actorsSession.reconciliationRecorder
        }),
        // encounter-entities.ts
        new areas.EncounterEntityTools({
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          entityInstantiation: deps.actorsCampaign.entityInstantiation
        }),
        // runtime-state.ts
        new areas.RuntimeStateTools({
          campaignId: deps.scope.campaignId,
          systemModuleId: deps.scope.systemModuleId,
          systemModuleVersion: deps.scope.systemModuleVersion,
          characters: deps.actors.characters,
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          resourceStateService: deps.actorsCampaign.resourceStateService,
          effectStateService: deps.actorsCampaign.effectStateService
        }),
        // effects.ts
        new areas.EffectTools({
          campaignId: deps.scope.campaignId,
          systemModuleId: deps.scope.systemModuleId,
          systemModuleVersion: deps.scope.systemModuleVersion,
          characters: deps.actors.characters,
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          runtimeSubjectEffects: deps.actors.runtimeSubjectEffects,
          effectStateService: deps.actorsCampaign.effectStateService
        }),
        // recovery.ts
        new areas.RecoveryTools({
          campaignId: deps.scope.campaignId,
          systemModuleId: deps.scope.systemModuleId,
          systemModuleVersion: deps.scope.systemModuleVersion,
          characters: deps.actors.characters,
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          runtimeSubjectEffects: deps.actors.runtimeSubjectEffects,
          recoveryService: deps.actorsCampaign.recoveryService
        }),
        // narrative.ts
        new areas.NarrativeStateTools({
          sessionId: deps.scope.sessionId,
          transaction: deps.scope.transaction,
          eventLog: deps.audit.eventLog,
          getEventMetadata: deps.scope.getEventMetadata,
          narrativeStateService: deps.narrativeCampaign.narrativeStateService
        }),
        new areas.NarrativeInfluenceTools({
          turnContextAvailable: deps.scope.turnContextAvailable,
          transaction: deps.scope.transaction,
          getEventMetadata: deps.scope.getEventMetadata,
          narrativeStateService: deps.narrativeCampaign.narrativeStateService,
          pendingNarrativeInfluences: deps.narrative.pendingNarrativeInfluences,
          narrativeInfluenceService: deps.narrativeSession.narrativeInfluenceService
        }),
        // cadence.ts
        new areas.CadenceTools(deps.cadenceSession.cadenceService),
        // resolution.ts
        new areas.ResolutionTools(
          deps.scope.sessionId,
          deps.resolutionCampaign.resolutionService,
          deps.audit.eventLog
        )
      ],
      buildToolContext(deps)
    );
  }
}
