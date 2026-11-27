import type { OwnerAuditEntry } from '#domains/audit/types.js';
import type { Visibility } from '#shared/visibility.js';
import type { createCadenceService } from '#domains/cadence/service.js';
import type { EffectStateService } from '#domains/actors/state/effect-state-service.js';
import type { CharacterStateReconciliation } from '#domains/actors/state/projection-service.js';
import type { RecoveryStateService } from '#domains/actors/state/recovery-service.js';
import type { ResourceStateService } from '#domains/actors/state/resource-state-service.js';
import type { createCharacterService } from '#domains/actors/characters/service.js';
import type { CharacterSummary } from '#domains/actors/characters/types.js';
import type {
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRow
} from '#domains/narrative/pending-narrative-influence-repository.js';
import type { RuntimeSubjectEffectStateRow } from '#domains/actors/state/runtime-subject-effect-repository.js';
import type { RuntimeSubjectResourceStateRow } from '#domains/actors/state/runtime-subject-resource-repository.js';
import type { SessionRepository } from '#domains/campaign/sessions/session-repository.js';
import type { createCheckpointService } from '#domains/campaign/checkpoints.js';
import type { EntityInstantiationService } from '#domains/actors/encounter-entities/service.js';
import type { createNarrativeStateService } from '#domains/narrative/service.js';
import type { OwnedRuntimeCollectionsService } from '#domains/actors/owned-collections/service.js';
import type { createResolutionService } from '#domains/resolution/service.js';
import type { createRulesService } from '#domains/rules/rules-service.js';
import type { RuntimeSubjectRef } from '#domains/actors/runtime-subject.js';

export type ToolEventMetadata = { turnId: string; policyVersionId: number };

export type EventLogLike = {
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: { turnId?: string; policyVersionId?: number }
  ): number;
};

export type CharacterRecord = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

export type CharacterRepoLike = {
  get(id: string): CharacterRecord | null;
};

export type ResourceRepoLike = {
  get(subject: RuntimeSubjectRef, resourceId: string): RuntimeSubjectResourceStateRow | null;
};

export type EffectRepoLike = {
  get(id: string): RuntimeSubjectEffectStateRow | null;
};

export type ToolTransactionRunner = <T>(work: () => T) => T;

export type CharacterProjectionRefreshReason =
  'owned_item_granted' | 'owned_item_location_changed' | 'power_prepared' | 'power_unprepared';

export type ExplanationRepositoryLike = {
  create(input: {
    explanationRef: string;
    eventId: number;
    turnId: string;
    policyVersionId: number;
    stateIds: string[];
    visibility: Visibility;
    decisionKind: string;
    summary: string;
    outcomeEventId?: number | null;
  }): OwnerAuditEntry;
};

export type PendingNarrativeInfluenceRepositoryLike = {
  enqueue(input: {
    explanationRef: string;
    turnId: string;
    policyVersionId: number;
    stateIds: string[];
    visibility: Visibility;
    summary: string;
  }): PendingNarrativeInfluenceRow;
  listByTurn(turnId: string): PendingNarrativeInfluenceRow[];
  listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[];
  deleteByTurn(turnId: string): unknown;
};

type RulesService = ReturnType<typeof createRulesService>;
type CheckpointService = ReturnType<typeof createCheckpointService>;
type CharacterService = ReturnType<typeof createCharacterService>;
type CadenceService = ReturnType<typeof createCadenceService>;
type ResolutionService = ReturnType<typeof createResolutionService>;
type NarrativeStateService = ReturnType<typeof createNarrativeStateService>;

/**
 * Everything a tool handler may use. `createSessionRuntime` in `src/runtime/session-runtime.ts`
 * builds the one context that the live session and the MCP server both use. Services are narrow
 * `Pick`s so tests can pass fakes.
 */
export type ToolContext = {
  campaignId: string;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  rulesPackId: string;
  /** Whether a turn context is configured; gates `record_narrative_influence`. */
  turnContextAvailable: boolean;
  transaction: ToolTransactionRunner;
  eventLog: EventLogLike;
  getEventMetadata: () => ToolEventMetadata | undefined;
  characters: CharacterRepoLike;
  resourceRepo: ResourceRepoLike;
  effectRepo: EffectRepoLike;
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
  explanations: ExplanationRepositoryLike;
  pendingNarrativeInfluences: PendingNarrativeInfluenceRepositoryLike;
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
