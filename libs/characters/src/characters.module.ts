import type { GameDb } from '@storywarden/core/database';
import {
  SqliteCharacterDerivedStateRepository,
  type CharacterDerivedStateRepository
} from './infrastructure/persistence/sqlite-character-derived-state.repository';
import {
  SqliteCharacterRepository,
  type CharacterRepository
} from './infrastructure/persistence/sqlite-character.repository';
import {
  SqliteEncounterEntityRepository,
  type EncounterEntityRepository
} from './infrastructure/persistence/sqlite-encounter-entity.repository';
import {
  SqliteOwnedItemRepository,
  type OwnedItemRepository
} from './infrastructure/persistence/sqlite-owned-item.repository';
import {
  SqlitePreparedPowerRepository,
  type PreparedPowerRepository
} from './infrastructure/persistence/sqlite-prepared-power.repository';
import {
  SqliteRuntimeSubjectEffectRepository,
  type RuntimeSubjectEffectRepository
} from './infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import {
  SqliteRuntimeSubjectResourceRepository,
  type RuntimeSubjectResourceRepository
} from './infrastructure/persistence/sqlite-runtime-subject-resource.repository';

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
