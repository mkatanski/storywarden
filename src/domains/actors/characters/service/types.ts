import type { CharacterRepository } from '../character-repository.js';
import type { CharacterSchemaValidator } from '../schema-validator.js';
import type {
  CharacterStateProjectionService,
  CharacterStateReconciliation
} from '../../state/projection-service.js';
import type { AdvancementDerivedStateService } from '../../advancement/service.js';
import type { TransactionRunner } from '#infra/db/database.js';
import type { OwnedItemLocation } from '../../owned-collections/types.js';
import type { OwnedRuntimeCollectionsService } from '../../owned-collections/service.js';
import type { OwnedRuntimeCollectionsLookup } from '../../ports.js';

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
  repo: CharacterRepository;
  transaction: TransactionRunner;
  projectionService: Pick<CharacterStateProjectionService, 'reconcileCharacterState'>;
  advancementDerivedStateService?: Pick<AdvancementDerivedStateService, 'compile' | 'upsert'>;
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
  /** The system's legality rules, which reloading a sheet reconciles the collections against. */
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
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
