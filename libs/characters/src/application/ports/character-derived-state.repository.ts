import type { CharacterDerivedStateRecord } from '../../domain/advancement.types';

/** The derived state an advancement provider compiled for each runtime character, one per character. */
export abstract class CharacterDerivedStateRepository {
  /** Stores the character's derived state, replacing the one stored before. */
  abstract upsert(input: CharacterDerivedStateRecord): void;
  abstract get(characterId: string): CharacterDerivedStateRecord | null;
}
