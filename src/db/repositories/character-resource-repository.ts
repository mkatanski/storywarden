import type { Visibility } from '../../audit/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';

export type CharacterResourceStateRow = {
  subject: RuntimeSubjectRef;
  characterId: string;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

type CharacterResourceStateSqlRow = {
  subjectKind: RuntimeSubjectRef['kind'];
  characterId: string;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

function assertCharacterSubject(subject: RuntimeSubjectRef) {
  if (subject.kind !== 'character') {
    throw new Error(`Character resource repository does not support subject kind ${subject.kind}`);
  }

  return subject.id;
}

function normalizeCharacterId(value: string | RuntimeSubjectRef) {
  return typeof value === 'string' ? value : assertCharacterSubject(value);
}

function hydrateRow(row: CharacterResourceStateSqlRow): CharacterResourceStateRow {
  return {
    subject: {
      kind: row.subjectKind,
      id: row.characterId
    },
    characterId: row.characterId,
    resourceId: row.resourceId,
    currentValue: row.currentValue,
    maxValue: row.maxValue,
    visibility: row.visibility,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function createCharacterResourceRepository(db: GameDb) {
  return {
    upsert(
      input:
        | {
            characterId: string;
            resourceId: string;
            currentValue: number;
            maxValue: number;
            visibility: Visibility;
          }
        | {
            subject: RuntimeSubjectRef;
            resourceId: string;
            currentValue: number;
            maxValue: number;
            visibility: Visibility;
          }
    ) {
      const characterId =
        'characterId' in input ? input.characterId : assertCharacterSubject(input.subject);

      db.prepare(
        `INSERT INTO runtime_subject_resource_states (
           subject_kind,
           subject_id,
           resource_id,
           current_value,
           max_value,
           visibility
         ) VALUES ('character', ?, ?, ?, ?, ?)
         ON CONFLICT(subject_kind, subject_id, resource_id) DO UPDATE SET
           current_value = excluded.current_value,
           max_value = excluded.max_value,
           visibility = excluded.visibility,
           updated_at = CURRENT_TIMESTAMP`
      ).run(characterId, input.resourceId, input.currentValue, input.maxValue, input.visibility);
    },
    get(subjectOrCharacterId: string | RuntimeSubjectRef, resourceId: string) {
      const characterId = normalizeCharacterId(subjectOrCharacterId);
      const row = db
        .prepare(
          `SELECT
             subject_kind AS subjectKind,
             subject_id AS characterId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_resource_states
           WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = ?`
        )
        .get(characterId, resourceId) as CharacterResourceStateSqlRow | undefined;

      return row ? hydrateRow(row) : null;
    },
    listByCharacter(characterId: string) {
      const rows = db
        .prepare(
          `SELECT
             subject_kind AS subjectKind,
             subject_id AS characterId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_resource_states
           WHERE subject_kind = 'character' AND subject_id = ?
           ORDER BY resource_id`
        )
        .all(characterId) as CharacterResourceStateSqlRow[];

      return rows.map(hydrateRow);
    },
    listBySubject(subject: RuntimeSubjectRef) {
      return this.listByCharacter(assertCharacterSubject(subject));
    }
  };
}
