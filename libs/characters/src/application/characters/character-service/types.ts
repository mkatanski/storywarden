import type { TransactionRunner } from '@storywarden/core/database';
import type { CharacterRepository } from '../../ports/character.repository';
import type { CharacterRulesLookups } from '../../ports/character-rules-lookups.port';
import type { CharacterSchemas } from '../../ports/character-schemas.port';
import type { CharacterSheetFiles } from '../../ports/character-sheet-files.port';
import type { CharactersSystemSource } from '../../ports/characters-system-source.port';
import type {
  CharacterStateProjectionService,
  CharacterStateReconciliation
} from '../../state/character-state-projection.service';
import type { AdvancementDerivedStateService } from '../../advancement/advancement-derived-state.service';
import type {
  CharacterCollectionsReconciliation,
  OwnedRuntimeCollectionsService
} from '../../owned-collections/owned-runtime-collections.service';

/**
 * What `CharacterService` and its collaborators work with: the stores, the other character
 * services, the pinned modules' definitions, rules lookups and character schemas, and the sheet
 * files.
 */
export type CharacterServiceDeps = {
  repo: CharacterRepository;
  transaction: TransactionRunner;
  projectionService: CharacterStateProjectionService;
  advancementDerivedStateService: AdvancementDerivedStateService;
  ownedRuntimeCollections: OwnedRuntimeCollectionsService;
  systems: CharactersSystemSource;
  rulesLookups: CharacterRulesLookups;
  schemas: CharacterSchemas;
  files: CharacterSheetFiles;
};

export type NewCharacterResult = {
  characterId: string;
  reconciliation: CharacterStateReconciliation;
};

export type ReloadCharacterResult = {
  reconciliation: CharacterStateReconciliation;
  collectionReconciliation: CharacterCollectionsReconciliation;
};
