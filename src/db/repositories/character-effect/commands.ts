import type { Visibility } from '../../../audit/types.js';
import type { RuntimeSubjectRef } from '../../../runtime-subjects/types.js';
import type { GameDb } from '../../database.js';
import { assertCharacterSubject } from './rows.js';

/** A new effect state, addressed by `characterId` or by a character `subject`. */
export type CreateCharacterEffectInput =
  | {
      id: string;
      characterId: string;
      effectId: string;
      status: 'active' | 'expired' | 'removed' | 'superseded';
      visibility: Visibility;
      exclusiveSlotKey?: string;
      durationJson: string;
      stateJson: string;
      appliedAt: string;
      endedAt?: string | null;
    }
  | {
      id: string;
      subject: RuntimeSubjectRef;
      effectId: string;
      status: 'active' | 'expired' | 'removed' | 'superseded';
      visibility: Visibility;
      exclusiveSlotKey?: string;
      durationJson: string;
      stateJson: string;
      appliedAt: string;
      endedAt?: string | null;
    };

export type UpdateCharacterEffectStatusInput = {
  id: string;
  status: 'active' | 'expired' | 'removed' | 'superseded';
  endedAt?: string | null;
};

export type UpdateCharacterEffectDurationInput = { id: string; durationJson: string };

export function createCharacterEffect(db: GameDb, input: CreateCharacterEffectInput) {
  const characterId =
    'characterId' in input ? input.characterId : assertCharacterSubject(input.subject);

  db.prepare(
    `INSERT INTO runtime_subject_effect_states (
           id,
           subject_kind,
           subject_id,
           effect_id,
           status,
           visibility,
           exclusive_slot_key,
           duration_json,
           state_json,
           applied_at,
           ended_at
         ) VALUES (?, 'character', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.id,
    characterId,
    input.effectId,
    input.status,
    input.visibility,
    input.exclusiveSlotKey ?? null,
    input.durationJson,
    input.stateJson,
    input.appliedAt,
    input.endedAt ?? null
  );
}

export function updateCharacterEffectStatus(db: GameDb, input: UpdateCharacterEffectStatusInput) {
  db.prepare(
    `UPDATE runtime_subject_effect_states
         SET status = ?,
             ended_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
  ).run(input.status, input.endedAt ?? null, input.id);
}

export function updateCharacterEffectDuration(
  db: GameDb,
  input: UpdateCharacterEffectDurationInput
) {
  db.prepare(
    `UPDATE runtime_subject_effect_states
         SET duration_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
  ).run(input.durationJson, input.id);
}
