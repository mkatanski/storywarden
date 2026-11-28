import {
  type CharacterReconciliationRecorder,
  type CharacterScope,
  type CharacterService,
  type CharactersSessionContext,
  type EffectStateService,
  type EntityInstantiationService,
  type OwnedRuntimeCollectionsService,
  type RecoveryStateService,
  type ResourceStateService,
  type RuntimeSubjectEffectRepository,
  CharacterTools,
  EffectTools,
  EncounterEntityTools,
  OwnedItemTools,
  type OwnedItemToolsDeps,
  PowerTools,
  type PowerToolsDeps,
  RecoveryTools,
  RuntimeStateTools
} from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import { type CadenceSessionModule, CadenceTools } from '@storywarden/combat';
import { SceneTools } from '@storywarden/campaigns';
import { NarrativeInfluenceTools, NarrativeStateTools } from '@storywarden/narrative';
import { type ResolutionCampaignModule, DiceTools, ResolutionTools } from '@storywarden/checks';
import { type RulesRepository, RulesTools } from '@storywarden/rules';
import type { TransactionRunner } from '@storywarden/core/database';
import { createToolRegistry, type ToolRegistry } from '@storywarden/core/mcp';
import type { CampaignProviders, NarrativeProviders } from '../scopes/app.scope';

/** The session the tools module is built for: its rules pack and turn context. */
export type ToolsScope = {
  sessionId: string;
  rulesPackId: string;
  /** Whether a turn context is configured; gates `record_narrative_influence`. */
  turnContextAvailable: boolean;
  transaction: TransactionRunner;
  /** The session as the services take it, built at each call with the current turn. */
  session: () => CharactersSessionContext;
};

/** The providers of `CharactersModule` that the character tools take. */
export type ToolCharacterProviders = {
  characterScope: CharacterScope;
  characterService: CharacterService;
  reconciliationRecorder: CharacterReconciliationRecorder;
  ownedRuntimeCollections: OwnedRuntimeCollectionsService;
  entityInstantiation: EntityInstantiationService;
  resourceStateService: ResourceStateService;
  effectStateService: EffectStateService;
  recoveryService: RecoveryStateService;
  runtimeSubjectEffects: RuntimeSubjectEffectRepository;
};

/** The providers of `CampaignsModule` that the scene tools take. */
export type ToolCampaignProviders = Pick<
  CampaignProviders,
  'sessions' | 'checkpoints' | 'checkpointService'
>;

/** The providers of `NarrativeModule` that the narrative tools take. */
export type ToolNarrativeProviders = Pick<
  NarrativeProviders,
  'narrativeStateService' | 'pendingNarrativeInfluences' | 'narrativeInfluenceService'
>;

/**
 * What the tools module receives: its scope, the providers of the application context and every
 * module of the campaign and session scopes that a tool takes services from. A tool class picks
 * its services from these.
 */
export type ToolsModuleDeps = {
  scope: ToolsScope;
  eventLog: EventLogRepository;
  rules: RulesRepository;
  characters: ToolCharacterProviders;
  campaign: ToolCampaignProviders;
  narrative: ToolNarrativeProviders;
  resolutionCampaign: ResolutionCampaignModule;
  cadenceSession: CadenceSessionModule;
};

/**
 * The tools at session scope. It builds each tool class with only the services its tools use,
 * and the registry over every tool in registration order, which is the order `tools/list` returns.
 * `tools.module.spec.ts` pins that order; the `tools/list` snapshot sorts by name and
 * pins only the contracts. Every caller of the registry, the live session and the MCP server
 * process alike, gets it from here.
 */
export class ToolsModule {
  readonly registry: ToolRegistry;

  constructor(deps: ToolsModuleDeps) {
    const { scope, eventLog, characters, campaign, narrative } = deps;
    const { characterScope } = characters;
    // The character, scene and narrative tools take the session of each call: the services read the
    // campaign, its pin and lookups from it, and the events its session and turn. The character
    // tools share it with the runner and the event log; rules and resolution tools take only what
    // they use.
    const characterEvents = {
      session: scope.session,
      transaction: scope.transaction,
      eventLog
    };
    // The owned item and power tools take the same services: both mutate a character's owned
    // runtime collections and refresh its projection afterwards.
    const ownedCollections: OwnedItemToolsDeps & PowerToolsDeps = {
      ...characterEvents,
      characterScope,
      ownedRuntimeCollections: characters.ownedRuntimeCollections,
      refreshCharacterProjection: (session, { characterId }) =>
        characters.characterService.refreshCharacterProjection(session, {
          characterId,
          trigger: 'runtime_collection_mutated'
        }),
      reconciliationRecorder: characters.reconciliationRecorder
    };

    this.registry = createToolRegistry([
      new DiceTools(),
      new RulesTools({
        sessionId: scope.sessionId,
        rulesPackId: scope.rulesPackId,
        rules: deps.rules,
        eventLog
      }),
      new CharacterTools({
        session: scope.session,
        characterScope,
        characterService: characters.characterService,
        reconciliationRecorder: characters.reconciliationRecorder,
        transaction: scope.transaction
      }),
      new SceneTools({
        session: scope.session,
        sessions: campaign.sessions,
        eventLog,
        checkpointService: campaign.checkpointService,
        checkpoints: campaign.checkpoints
      }),
      new OwnedItemTools(ownedCollections),
      new PowerTools(ownedCollections),
      new EncounterEntityTools({
        ...characterEvents,
        entityInstantiation: characters.entityInstantiation
      }),
      new RuntimeStateTools({
        ...characterEvents,
        characterScope,
        resourceStateService: characters.resourceStateService,
        effectStateService: characters.effectStateService
      }),
      new EffectTools({
        ...characterEvents,
        characterScope,
        runtimeSubjectEffects: characters.runtimeSubjectEffects,
        effectStateService: characters.effectStateService
      }),
      new RecoveryTools({
        ...characterEvents,
        characterScope,
        runtimeSubjectEffects: characters.runtimeSubjectEffects,
        recoveryService: characters.recoveryService
      }),
      new NarrativeStateTools({
        session: scope.session,
        transaction: scope.transaction,
        eventLog,
        narrativeStateService: narrative.narrativeStateService
      }),
      new NarrativeInfluenceTools({
        turnContextAvailable: scope.turnContextAvailable,
        session: scope.session,
        transaction: scope.transaction,
        narrativeStateService: narrative.narrativeStateService,
        pendingNarrativeInfluences: narrative.pendingNarrativeInfluences,
        narrativeInfluenceService: narrative.narrativeInfluenceService
      }),
      new CadenceTools(deps.cadenceSession.cadenceService),
      new ResolutionTools(scope.sessionId, deps.resolutionCampaign.resolutionService, eventLog)
    ]);
  }
}
