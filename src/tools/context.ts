import type { EventLog } from '#domains/audit/index.js';
import type { CadenceService } from '#domains/cadence/index.js';
import type {
  CharacterReconciliationRecorder,
  CharacterRepository,
  CharacterService,
  CharacterSummary,
  EffectStateService,
  EntityInstantiationService,
  OwnedRuntimeCollectionsService,
  RecoveryStateService,
  ResourceStateService,
  RuntimeSubjectEffectRepository
} from '#domains/actors/index.js';
import type {
  NarrativeInfluenceService,
  NarrativeStateService,
  PendingNarrativeInfluenceRepository
} from '#domains/narrative/index.js';
import type { ResolutionService } from '#domains/resolution/index.js';
import type { RulesService } from '#domains/rules/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import type { CharacterProjectionRefresh } from './support/runtime-events.js';

export type ToolEventMetadata = { turnId: string; policyVersionId: number };

/**
 * Everything a `defineTool` handler may use. `ToolsModule` (`src/tools/tools-module.ts`) builds the
 * one context of a session for the areas that are not tool classes yet; a tool class receives only
 * its own services through its constructor instead. Services are narrow `Pick`s so tests can pass
 * fakes. SW-67 removes this type once every area is a tool class.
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
  refreshCharacterProjection: CharacterProjectionRefresh['refreshCharacterProjection'];
  reconciliationRecorder: Pick<CharacterReconciliationRecorder, 'record'>;
  pendingNarrativeInfluences: Pick<PendingNarrativeInfluenceRepository, 'enqueue'>;
  narrativeInfluenceService: Pick<NarrativeInfluenceService, 'persist'>;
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
  listScopedCharacterSummaries: () => CharacterSummary[];
  characterService: Pick<CharacterService, 'exportCharacter' | 'reloadCharacter'>;
  cadenceService: Pick<CadenceService, 'getCadenceState' | 'execute'>;
  resolutionService: Pick<
    ResolutionService,
    'resolveCheck' | 'resolveSave' | 'resolveAttack' | 'resolveContest'
  >;
};
