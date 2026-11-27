import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import type { AuditEventEntry, EventMetadata } from './types.js';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';

/** The append-only log of everything that happened in a session, with each entry's visibility. */
export interface EventLog {
  /** Appends one event and returns its id. A turn id must name a turn of the same session. */
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: EventMetadata
  ): number;
  /** The newest `limit` events of the session, newest first. */
  listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  /** Every non-public event of the session, oldest first. */
  listOwnerAudit(sessionId: string): AuditEventEntry[];
}

const turnMetadataRowSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  policyVersionId: z.number().int()
});

type TurnMetadataRow = z.infer<typeof turnMetadataRowSchema>;

const eventRowSchema = z.object({
  eventId: z.number().int(),
  kind: z.string(),
  payloadJson: z.string(),
  visibility: visibilitySchema.nullable(),
  turnId: z.string().nullable(),
  policyVersionId: z.number().int().nullable(),
  createdAt: z.string()
});

type EventRow = z.infer<typeof eventRowSchema>;

// Event payloads are whatever the caller appended; their shape is checked where they are used.
const payloadSchema = z.unknown();

function toAuditEventEntry(row: EventRow): AuditEventEntry {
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

export class SqliteEventLog implements EventLog {
  private readonly selectTurnMetadata: RowQuery<TurnMetadataRow>;
  private readonly selectRecent: RowQuery<EventRow>;
  private readonly selectOwnerAudit: RowQuery<EventRow>;

  constructor(private readonly db: GameDb) {
    this.selectTurnMetadata = prepareRowQuery(db, {
      label: 'event turn',
      row: turnMetadataRowSchema,
      sql: `SELECT
               id,
               session_id AS sessionId,
               policy_version_id AS policyVersionId
             FROM turns
             WHERE id = ?`
    });
    this.selectRecent = prepareRowQuery(db, {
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
    this.selectOwnerAudit = prepareRowQuery(db, {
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
  }

  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility: Visibility = 'public',
    metadata: EventMetadata = {}
  ): number {
    const linked = this.linkToTurn(sessionId, metadata);
    const result = this.db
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
        linked.turnId ?? null,
        linked.policyVersionId ?? null
      );

    return Number(result.lastInsertRowid);
  }

  listRecent(sessionId: string, limit = 20): AuditEventEntry[] {
    return this.selectRecent.all(sessionId, limit).map(toAuditEventEntry);
  }

  listOwnerAudit(sessionId: string): AuditEventEntry[] {
    return this.selectOwnerAudit.all(sessionId).map(toAuditEventEntry);
  }

  /** Checks that the turn belongs to the session and fills in the turn's policy version. */
  private linkToTurn(sessionId: string, metadata: EventMetadata): EventMetadata {
    if (metadata.turnId === undefined && metadata.policyVersionId !== undefined) {
      throw new Error('Cannot append event with policyVersionId without turnId');
    }

    if (!metadata.turnId) {
      return metadata;
    }

    const turn = this.selectTurnMetadata.get(metadata.turnId);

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

    return { ...metadata, policyVersionId: turn.policyVersionId };
  }
}

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createEventLog(db: GameDb): EventLog {
  return new SqliteEventLog(db);
}
