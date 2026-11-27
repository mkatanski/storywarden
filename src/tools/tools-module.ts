import type {
  ActorsCampaignModule,
  ActorsModule,
  ActorsSessionModule
} from '#domains/actors/index.js';
import type { AuditModule, EventMetadata } from '#domains/audit/index.js';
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
import { CadenceTools } from './cadence.js';
import { CharacterTools } from './characters.js';
import { DiceTools } from './dice.js';
import { EffectTools } from './effects.js';
import { EncounterEntityTools } from './encounter-entities.js';
import { NarrativeInfluenceTools, NarrativeStateTools } from './narrative.js';
import { OwnedItemTools, type OwnedItemToolsDeps } from './owned-items.js';
import { PowerTools, type PowerToolsDeps } from './powers.js';
import { RecoveryTools } from './recovery.js';
import { createToolRegistry, type ToolRegistry } from './registry.js';
import { ResolutionTools } from './resolution.js';
import { RulesTools } from './rules.js';
import { RuntimeStateTools } from './runtime-state.js';
import { SceneTools } from './scene.js';

/** The session the tools module is built for: its campaign, rules pack and turn context. */
export type ToolsScope = {
  campaignId: string;
  sessionId: string;
  rulesPackId: string;
  /** Whether a turn context is configured; gates `record_narrative_influence`. */
  turnContextAvailable: boolean;
  transaction: TransactionRunner;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => Required<EventMetadata> | undefined;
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

/**
 * The tools at session scope. It builds each tool class with only the services its tools use,
 * and the registry over every tool in registration order, which is the order `tools/list` returns.
 * `tests/tools/tool-table.test.ts` pins that order; the `tools/list` snapshot sorts by name and
 * pins only the contracts. Every caller of the registry, the live session and the MCP server
 * process alike, gets it from here.
 */
export class ToolsModule {
  readonly registry: ToolRegistry;

  constructor(deps: ToolsModuleDeps) {
    const { scope, audit, actors, actorsCampaign, actorsSession, narrativeCampaign } = deps;
    const { characterScope } = actorsCampaign;
    // The tools that change actor or narrative state run in the session's transactions and append
    // their events, with the turn metadata, to the session's event log. Scene, rules and resolution
    // tools take only what they use.
    const sessionEvents = {
      sessionId: scope.sessionId,
      transaction: scope.transaction,
      eventLog: audit.eventLog,
      getEventMetadata: scope.getEventMetadata
    };
    // The owned item and power tools take the same services: both mutate a character's owned
    // runtime collections and refresh its projection afterwards.
    const ownedCollections: OwnedItemToolsDeps & PowerToolsDeps = {
      ...sessionEvents,
      characterScope,
      ownedRuntimeCollections: actorsCampaign.ownedRuntimeCollections,
      refreshCharacterProjection: ({ characterId }) =>
        actorsCampaign.characterService.refreshCharacterProjection({
          campaignId: scope.campaignId,
          characterId,
          trigger: 'runtime_collection_mutated'
        }),
      reconciliationRecorder: actorsSession.reconciliationRecorder
    };

    this.registry = createToolRegistry([
      new DiceTools(),
      new RulesTools({
        sessionId: scope.sessionId,
        rulesPackId: scope.rulesPackId,
        rules: deps.rules.rules,
        eventLog: audit.eventLog
      }),
      new CharacterTools({
        campaignId: scope.campaignId,
        characterScope,
        characterService: actorsCampaign.characterService,
        reconciliationRecorder: actorsSession.reconciliationRecorder,
        transaction: scope.transaction
      }),
      new SceneTools({
        sessionId: scope.sessionId,
        sessions: deps.campaign.sessions,
        eventLog: audit.eventLog,
        checkpoints: deps.campaign.checkpoints,
        saveCheckpoint: scope.saveCheckpoint
      }),
      new OwnedItemTools(ownedCollections),
      new PowerTools(ownedCollections),
      new EncounterEntityTools({
        ...sessionEvents,
        entityInstantiation: actorsCampaign.entityInstantiation
      }),
      new RuntimeStateTools({
        ...sessionEvents,
        characterScope,
        resourceStateService: actorsCampaign.resourceStateService,
        effectStateService: actorsCampaign.effectStateService
      }),
      new EffectTools({
        ...sessionEvents,
        characterScope,
        runtimeSubjectEffects: actors.runtimeSubjectEffects,
        effectStateService: actorsCampaign.effectStateService
      }),
      new RecoveryTools({
        ...sessionEvents,
        characterScope,
        runtimeSubjectEffects: actors.runtimeSubjectEffects,
        recoveryService: actorsCampaign.recoveryService
      }),
      new NarrativeStateTools({
        ...sessionEvents,
        narrativeStateService: narrativeCampaign.narrativeStateService
      }),
      new NarrativeInfluenceTools({
        turnContextAvailable: scope.turnContextAvailable,
        transaction: scope.transaction,
        getEventMetadata: scope.getEventMetadata,
        narrativeStateService: narrativeCampaign.narrativeStateService,
        pendingNarrativeInfluences: deps.narrative.pendingNarrativeInfluences,
        narrativeInfluenceService: deps.narrativeSession.narrativeInfluenceService
      }),
      new CadenceTools(deps.cadenceSession.cadenceService),
      new ResolutionTools(
        scope.sessionId,
        deps.resolutionCampaign.resolutionService,
        audit.eventLog
      )
    ]);
  }
}
