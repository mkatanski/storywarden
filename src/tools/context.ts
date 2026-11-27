import type { EventLog, ExplanationRepository } from '#domains/audit/index.js';
import type { CadenceService } from '#domains/cadence/index.js';
import type {
  CharacterRepository,
  CharacterService,
  CharacterStateReconciliation,
  CharacterSummary,
  EffectStateService,
  EntityInstantiationService,
  OwnedRuntimeCollectionsService,
  RecoveryStateService,
  ResourceStateService,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectResourceRepository
} from '#domains/actors/index.js';
import type {
  NarrativeStateService,
  PendingNarrativeInfluenceRepository
} from '#domains/narrative/index.js';
import type { CheckpointService, SessionRepository } from '#domains/campaign/index.js';
import type { ResolutionService } from '#domains/resolution/index.js';
import type { RulesService } from '#domains/rules/index.js';
import type { TransactionRunner } from '#infra/db/database.js';

export type ToolEventMetadata = { turnId: string; policyVersionId: number };

export type CharacterProjectionRefreshReason =
  'owned_item_granted' | 'owned_item_location_changed' | 'power_prepared' | 'power_unprepared';

/**
 * Everything a tool handler may use. `createSessionRuntime` in
 * `src/composition/session-runtime.ts` builds the one context that every caller of the registry
 * uses, in the live session and in the MCP server process alike. Services are narrow `Pick`s so
 * tests can pass fakes.
 */
export type ToolContext = {
  campaignId: string;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  rulesPackId: string;
  /** Whether a turn context is configured; gates `record_narrative_influence`. */
  turnContextAvailable: boolean;
  transaction: TransactionRunner;
  eventLog: Pick<EventLog, 'append'>;
  getEventMetadata: () => ToolEventMetadata | undefined;
  characters: Pick<CharacterRepository, 'get'>;
  resourceRepo: Pick<RuntimeSubjectResourceRepository, 'get'>;
  effectRepo: Pick<RuntimeSubjectEffectRepository, 'get'>;
  resourceStateService: Pick<
    ResourceStateService,
    'listResources' | 'restoreResource' | 'setResourceValue' | 'spendResource'
  >;
  effectStateService: Pick<
    EffectStateService,
    'applyEffect' | 'evaluateEffectExpiry' | 'expireEffects' | 'listEffects' | 'removeEffect'
  >;
  recoveryService: Pick<RecoveryStateService, 'applyRecovery'>;
  ownedRuntimeCollections: Pick<
    OwnedRuntimeCollectionsService,
    | 'getOwnedItem'
    | 'grantItem'
    | 'setItemLocation'
    | 'listOwnedItems'
    | 'preparePower'
    | 'unpreparePower'
    | 'listPowerState'
  >;
  entityInstantiation: Pick<EntityInstantiationService, 'instantiate' | 'remove'>;
  refreshCharacterProjection: (input: {
    characterId: string;
    reason: CharacterProjectionRefreshReason;
  }) => CharacterStateReconciliation | null;
  explanations: Pick<ExplanationRepository, 'create'>;
  pendingNarrativeInfluences: Pick<
    PendingNarrativeInfluenceRepository,
    'enqueue' | 'listByTurn' | 'listFinalizableBySession' | 'deleteByTurn'
  >;
  narrativeStateService: Pick<
    NarrativeStateService,
    | 'registerNarrativeRef'
    | 'upsertRelationshipState'
    | 'recordNarrativeConsequence'
    | 'advanceNarrativeThread'
    | 'promoteNarrativeState'
    | 'resolveNarrativeState'
    | 'listNarrativeState'
  >;
  rules: Pick<
    RulesService,
    'search' | 'getCompendiumEntry' | 'searchCompendium' | 'getRelated' | 'buildPlayBundle'
  >;
  sessions: Pick<SessionRepository, 'getSceneState' | 'setSceneState'>;
  checkpoints: Pick<CheckpointService, 'load'>;
  saveCheckpoint: (label: string) => Promise<string>;
  listScopedCharacterSummaries: () => CharacterSummary[];
  characterService: Pick<CharacterService, 'exportCharacter' | 'reloadCharacter'>;
  cadenceService: Pick<CadenceService, 'getCadenceState' | 'execute'>;
  resolutionService: Pick<
    ResolutionService,
    'resolveCheck' | 'resolveSave' | 'resolveAttack' | 'resolveContest'
  >;
};
