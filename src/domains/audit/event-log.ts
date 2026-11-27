import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareRowQuery } from '#infra/db/row-query.js';
import { type AuditEventEntry } from './types.js';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';

const turnMetadataRowSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  policyVersionId: z.number().int()
});

const eventRowSchema = z.object({
  eventId: z.number().int(),
  kind: z.string(),
  payloadJson: z.string(),
  visibility: visibilitySchema.nullable(),
  turnId: z.string().nullable(),
  policyVersionId: z.number().int().nullable(),
  createdAt: z.string()
});

// Event payloads are whatever the caller appended; their shape is checked where they are used.
const payloadSchema = z.unknown();

function toAuditEventEntry(row: z.infer<typeof eventRowSchema>): AuditEventEntry {
  return {
    eventId: row.eventId,
    kind: row.kind,
    payload: parseJsonColumn(payloadSchema, row.payloadJson, {
      column: 'payload_json',
      owner: `event ${row.eventId}`
    }),
    visibility: row.visibility ?? 'public',
    turnId: row.turnId,
    policyVersionId: row.policyVersionId,
    createdAt: row.createdAt
  };
}

export function createEventLog(db: GameDb) {
  const selectTurnMetadata = prepareRowQuery(db, {
    label: 'event turn',
    row: turnMetadataRowSchema,
    sql: `SELECT
             id,
             session_id AS sessionId,
             policy_version_id AS policyVersionId
           FROM turns
           WHERE id = ?`
  });
  const selectRecent = prepareRowQuery(db, {
    label: 'event log',
    row: eventRowSchema,
    sql: `SELECT
             id AS eventId,
             kind,
             payload_json AS payloadJson,
             visibility,
             turn_id AS turnId,
             policy_version_id AS policyVersionId,
             created_at AS createdAt
           FROM event_log
           WHERE session_id = ?
           ORDER BY id DESC
           LIMIT ?`
  });
  const selectOwnerAudit = prepareRowQuery(db, {
    label: 'event log',
    row: eventRowSchema,
    sql: `SELECT
             id AS eventId,
             kind,
             payload_json AS payloadJson,
             visibility,
             turn_id AS turnId,
             policy_version_id AS policyVersionId,
             created_at AS createdAt
           FROM event_log
           WHERE session_id = ?
             AND visibility != 'public'
           ORDER BY id ASC`
  });

  return {
    append(
      sessionId: string,
      kind: string,
      payload: unknown,
      visibility: Visibility = 'public',
      metadata: { turnId?: string; policyVersionId?: number } = {}
    ) {
      if (metadata.turnId === undefined && metadata.policyVersionId !== undefined) {
        throw new Error('Cannot append event with policyVersionId without turnId');
      }

      if (metadata.turnId) {
        const turn = selectTurnMetadata.get(metadata.turnId);

        if (!turn) {
          throw new Error(`Cannot append event for missing turn ${metadata.turnId}`);
        }

        if (turn.sessionId !== sessionId) {
          throw new Error(`Cannot append event for turn ${metadata.turnId} in another session`);
        }

        if (
          metadata.policyVersionId !== undefined &&
          metadata.policyVersionId !== turn.policyVersionId
        ) {
          throw new Error(
            `Cannot append event with policy version ${metadata.policyVersionId} for turn ${metadata.turnId}`
          );
        }

        metadata = {
          ...metadata,
          policyVersionId: turn.policyVersionId
        };
      }

      const result = db
        .prepare(
          `INSERT INTO event_log (
             session_id,
             kind,
             payload_json,
             visibility,
             turn_id,
             policy_version_id
           ) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          sessionId,
          kind,
          JSON.stringify(payload),
          visibility,
          metadata.turnId ?? null,
          metadata.policyVersionId ?? null
        );

      return Number(result.lastInsertRowid);
    },
    listRecent(sessionId: string, limit = 20) {
      return selectRecent.all(sessionId, limit).map(toAuditEventEntry);
    },
    listOwnerAudit(sessionId: string) {
      return selectOwnerAudit.all(sessionId).map(toAuditEventEntry);
    }
  };
}
