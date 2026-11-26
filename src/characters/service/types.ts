import type { CharacterSummary } from '../../core/types.js';
import type {
  CharacterStateProjectionService,
  CharacterStateReconciliation
} from '../../character-state/projection-service.js';
import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../../advancement-derived-state/types.js';
import type { PackScopedRef } from '../../capabilities/types.js';
import type {
  OwnedItemInstance,
  OwnedItemLocation
} from '../../owned-runtime-collections/types.js';
import type { OwnedRuntimeCollectionsService } from '../../owned-runtime-collections/service.js';
import type { createCharacterSchemaValidator } from '../schema-validator.js';

export type RuntimeCharacterRecord = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: string;
  sheetVersion: number;
  sourceLibraryId?: string;
  moduleSheet: Record<string, unknown>;
  derivedCache?: Record<string, unknown>;
};

type CharacterRepositoryLike = {
  get(id: string): RuntimeCharacterRecord | null;
  upsert(input: RuntimeCharacterRecord): void;
  listByCampaign(campaignId: string): Array<{ id: string }>;
  listSummaries(campaignId: string): CharacterSummary[];
};

export type CharacterServiceOptions = {
  dataDir: string;
  repo: CharacterRepositoryLike;
  transaction: <T>(work: () => T) => T;
  projectionService: CharacterStateProjectionService;
  advancementDerivedStateService?: {
    compile(input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      runtimeCollections?: DerivedRuntimeCollectionsView;
      lookup: Record<string, unknown>;
    }): CompiledCharacterDerivedState | null;
    upsert(input: { characterId: string; compiled: CompiledCharacterDerivedState }): void;
  };
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollections?: Pick<
    OwnedRuntimeCollectionsService,
    | 'grantItem'
    | 'listGrantedPowerRefs'
    | 'listOwnedItems'
    | 'listPowerState'
    | 'preparePower'
    | 'reconcileCharacterCollections'
    | 'setItemLocation'
  >;
  ownedRuntimeCollectionsLookup?: {
    isItemAssignmentLegal?: (input: {
      character: RuntimeCharacterRecord;
      item: OwnedItemInstance;
    }) => boolean;
    isPreparationLegal?: (input: {
      character: RuntimeCharacterRecord;
      powerRef: PackScopedRef;
    }) => boolean;
  };
  system: {
    id: string;
    version: string;
    character: {
      schemaPath: string;
      mappings: {
        displayName: string;
        summary: string[];
      };
      runtimeCollections?: {
        itemSeeds: Array<{
          path: string;
          kind: string;
          location: OwnedItemLocation;
          assignmentKey?: string;
        }>;
        preparedPowerSeeds: Array<{
          path: string;
          kind: string;
        }>;
      };
    };
    templates?: {
      charactersRoot: string;
    };
  };
};

export type CharacterSchemaValidator = ReturnType<typeof createCharacterSchemaValidator>;

/** What writing a character record and reconciling its runtime state go through. */
export type CharacterPersistenceDeps = Pick<
  CharacterServiceOptions,
  | 'repo'
  | 'transaction'
  | 'projectionService'
  | 'advancementDerivedStateService'
  | 'advancementDerivedStateLookup'
  | 'ownedRuntimeCollections'
  | 'system'
>;

export type NewCharacterResult = {
  characterId: string;
  reconciliation: CharacterStateReconciliation;
};

export type ReloadCharacterResult = {
  reconciliation: CharacterStateReconciliation;
  collectionReconciliation?: ReturnType<
    NonNullable<CharacterServiceOptions['ownedRuntimeCollections']>['reconcileCharacterCollections']
  >;
};
