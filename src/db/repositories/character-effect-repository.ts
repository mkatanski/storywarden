import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';
import {
  createCharacterEffect,
  updateCharacterEffectDuration,
  updateCharacterEffectStatus,
  type CreateCharacterEffectInput,
  type UpdateCharacterEffectDurationInput,
  type UpdateCharacterEffectStatusInput
} from './character-effect/commands.js';
import {
  getCharacterEffect,
  listActiveCharacterEffects,
  listCharacterEffects
} from './character-effect/queries.js';
import { assertCharacterSubject } from './character-effect/rows.js';

export type { CharacterEffectStateRow } from './character-effect/rows.js';

export function createCharacterEffectRepository(db: GameDb) {
  return {
    create(input: CreateCharacterEffectInput) {
      createCharacterEffect(db, input);
    },
    updateStatus(input: UpdateCharacterEffectStatusInput) {
      updateCharacterEffectStatus(db, input);
    },
    updateDuration(input: UpdateCharacterEffectDurationInput) {
      updateCharacterEffectDuration(db, input);
    },
    get(id: string) {
      return getCharacterEffect(db, id);
    },
    listByCharacter(characterId: string) {
      return listCharacterEffects(db, characterId);
    },
    listActiveByCharacter(characterId: string) {
      return listActiveCharacterEffects(db, characterId);
    },
    listBySubject(subject: RuntimeSubjectRef) {
      return this.listByCharacter(assertCharacterSubject(subject));
    },
    listActiveBySubject(subject: RuntimeSubjectRef) {
      return this.listActiveByCharacter(assertCharacterSubject(subject));
    }
  };
}
