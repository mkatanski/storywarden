import { Injectable } from '@nestjs/common';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DrizzleDatabase,
  eventLog,
  parseJsonColumn,
  runStatement,
  selectExists,
  selectRow,
  selectRows,
  turns,
  type DrizzleDb
} from '@storywarden/core/database';
import type { AuditEventEntry, EventMetadata } from '../../domain/audit.types';
import { visibilitySchema, type Visibility } from '@storywarden/shared/domain';
import { EventLogRepository } from '../../application/ports/event-log.repository';

const turnMetadataRow = {
  label: 'event turn',
  row: z.object({
    id: z.string(),
    sessionId: z.string(),
    policyVersionId: z.number().int()
  })
};

// The database does not constrain `visibility`, so every row is checked as it is read.
const eventRow = {
  label: 'event log',
  row: z.object({
    eventId: z.number().int(),
    kind: z.string(),
    payloadJson: z.string(),
    visibility: visibilitySchema.nullable(),
    turnId: z.string().nullable(),
    policyVersionId: z.number().int().nullable(),
    createdAt: z.string()
  })
};

type EventRow = z.infer<typeof eventRow.row>;

const EVENT_COLUMNS = {
  eventId: eventLog.id,
  kind: eventLog.kind,
  payloadJson: eventLog.payloadJson,
  visibility: eventLog.visibility,
  turnId: eventLog.turnId,
  policyVersionId: eventLog.policyVersionId,
  createdAt: eventLog.createdAt
};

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

/** The event log in the `event_log` table, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleEventLogRepository extends EventLogRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility: Visibility = 'public',
    metadata: EventMetadata = {}
  ): number {
    const linked = this.linkToTurn(sessionId, metadata);
    const result = runStatement(
      this.db.insert(eventLog).values({
        sessionId,
        kind,
        payloadJson: JSON.stringify(payload),
        visibility,
        turnId: linked.turnId ?? null,
        policyVersionId: linked.policyVersionId ?? null
      })
    );

    return Number(result.lastInsertRowid);
  }

  override listRecent(sessionId: string, limit = 20): AuditEventEntry[] {
    return selectRows(
      this.db
        .select(EVENT_COLUMNS)
        .from(eventLog)
        .where(eq(eventLog.sessionId, sessionId))
        .orderBy(desc(eventLog.id))
        .limit(limit),
      eventRow
    ).map(toAuditEventEntry);
  }

  override listOwnerAudit(sessionId: string): AuditEventEntry[] {
    return selectRows(
      this.db
        .select(EVENT_COLUMNS)
        .from(eventLog)
        .where(and(eq(eventLog.sessionId, sessionId), ne(eventLog.visibility, 'public')))
        .orderBy(eventLog.id),
      eventRow
    ).map(toAuditEventEntry);
  }

  override includes(sessionId: string, eventId: number): boolean {
    return selectExists(
      this.db
        .select({ found: sql`1` })
        .from(eventLog)
        .where(and(eq(eventLog.id, eventId), eq(eventLog.sessionId, sessionId)))
    );
  }

  override hasEvent(sessionId: string, kind: string): boolean {
    return selectExists(
      this.db
        .select({ found: sql`1` })
        .from(eventLog)
        .where(and(eq(eventLog.sessionId, sessionId), eq(eventLog.kind, kind)))
    );
  }

  /** Checks that the turn belongs to the session and fills in the turn's policy version. */
  private linkToTurn(sessionId: string, metadata: EventMetadata): EventMetadata {
    if (metadata.turnId === undefined && metadata.policyVersionId !== undefined) {
      throw new Error('Cannot append event with policyVersionId without turnId');
    }

    if (!metadata.turnId) {
      return metadata;
    }

    const turn = selectRow(
      this.db
        .select({
          id: turns.id,
          sessionId: turns.sessionId,
          policyVersionId: turns.policyVersionId
        })
        .from(turns)
        .where(eq(turns.id, metadata.turnId)),
      turnMetadataRow
    );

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
