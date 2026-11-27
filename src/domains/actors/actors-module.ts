import type { GameDb } from '#infra/db/database.js';
import {
  SqliteCharacterDerivedStateRepository,
  type CharacterDerivedStateRepository
} from './advancement/character-derived-state-repository.js';
import {
  SqliteCharacterRepository,
  type CharacterRepository
} from './characters/character-repository.js';
import {
  SqliteEncounterEntityRepository,
  type EncounterEntityRepository
} from './encounter-entities/encounter-entity-repository.js';
import {
  SqliteOwnedItemRepository,
  type OwnedItemRepository
} from './owned-collections/owned-item-repository.js';
import {
  SqlitePreparedPowerRepository,
  type PreparedPowerRepository
} from './owned-collections/prepared-power-repository.js';
import {
  SqliteRuntimeSubjectEffectRepository,
  type RuntimeSubjectEffectRepository
} from './state/runtime-subject-effect-repository.js';
import {
  SqliteRuntimeSubjectResourceRepository,
  type RuntimeSubjectResourceRepository
} from './state/runtime-subject-resource-repository.js';

/**
 * The actors domain at app scope: the repositories of every campaign's characters, their derived
 * state, owned collections and runtime resources and effects, and the encounter entities.
 */
export class ActorsModule {
  readonly characters: CharacterRepository;
  readonly characterDerivedState: CharacterDerivedStateRepository;
  readonly encounterEntities: EncounterEntityRepository;
  readonly ownedItems: OwnedItemRepository;
  readonly preparedPowers: PreparedPowerRepository;
  readonly runtimeSubjectResources: RuntimeSubjectResourceRepository;
  readonly runtimeSubjectEffects: RuntimeSubjectEffectRepository;

  constructor(db: GameDb) {
    this.characters = new SqliteCharacterRepository(db);
    this.characterDerivedState = new SqliteCharacterDerivedStateRepository(db);
    this.encounterEntities = new SqliteEncounterEntityRepository(db);
    this.ownedItems = new SqliteOwnedItemRepository(db);
    this.preparedPowers = new SqlitePreparedPowerRepository(db);
    this.runtimeSubjectResources = new SqliteRuntimeSubjectResourceRepository(db);
    this.runtimeSubjectEffects = new SqliteRuntimeSubjectEffectRepository(db);
  }
}
