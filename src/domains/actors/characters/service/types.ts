import type { CharacterRepository } from '../character-repository.js';
import type { CharacterSchemaValidator } from '../schema-validator.js';
import type {
  CharacterStateProjectionService,
  CharacterStateReconciliation
} from '../../state/projection-service.js';
import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../../advancement/types.js';
import type { PackScopedRef } from '#domains/rules/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import type { OwnedItemInstance, OwnedItemLocation } from '../../owned-collections/types.js';
import type { OwnedRuntimeCollectionsService } from '../../owned-collections/service.js';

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

/** What `CharacterService` works with: its stores, the other actor services, and the system. */
export type CharacterServiceDeps = {
  dataDir: string;
  repo: Pick<CharacterRepository, 'get' | 'upsert' | 'listByCampaign' | 'listSummaries'>;
  transaction: TransactionRunner;
  projectionService: Pick<CharacterStateProjectionService, 'reconcileCharacterState'>;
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
  /** Checks sheets against the system's character schema (`system.character.schemaPath`). */
  validator: Pick<CharacterSchemaValidator, 'validate'>;
};

export type NewCharacterResult = {
  characterId: string;
  reconciliation: CharacterStateReconciliation;
};

export type ReloadCharacterResult = {
  reconciliation: CharacterStateReconciliation;
  collectionReconciliation?: ReturnType<
    NonNullable<CharacterServiceDeps['ownedRuntimeCollections']>['reconcileCharacterCollections']
  >;
};
