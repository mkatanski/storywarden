import type { Visibility } from '../../../audit/types.js';
import type { RuntimeSubjectRef } from '../../../runtime-subjects/types.js';

export type CharacterEffectStateRow = {
  id: string;
  subject: RuntimeSubjectRef;
  characterId: string;
  effectId: string;
  status: 'active' | 'expired' | 'removed' | 'superseded';
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** A `runtime_subject_effect_states` row as selected, before `hydrateRow` adds `subject`. */
export type CharacterEffectStateSqlRow = {
  id: string;
  subjectKind: RuntimeSubjectRef['kind'];
  characterId: string;
  effectId: string;
  status: CharacterEffectStateRow['status'];
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Returns the character id; this repository only stores effects on character subjects. */
export function assertCharacterSubject(subject: RuntimeSubjectRef) {
  if (subject.kind !== 'character') {
    throw new Error(`Character effect repository does not support subject kind ${subject.kind}`);
  }

  return subject.id;
}

export function hydrateRow(row: CharacterEffectStateSqlRow): CharacterEffectStateRow {
  return {
    id: row.id,
    subject: {
      kind: row.subjectKind,
      id: row.characterId
    },
    characterId: row.characterId,
    effectId: row.effectId,
    status: row.status,
    visibility: row.visibility,
    exclusiveSlotKey: row.exclusiveSlotKey,
    durationJson: row.durationJson,
    stateJson: row.stateJson,
    appliedAt: row.appliedAt,
    endedAt: row.endedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
