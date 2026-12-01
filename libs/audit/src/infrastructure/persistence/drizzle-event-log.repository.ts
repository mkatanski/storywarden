import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DrizzleDatabase,
  eventLog,
  parseJsonColumn,
  runInTransaction,
  runStatement,
  selectExists,
  selectRow,
  selectRows,
  sessions,
  turns,
  type DrizzleDb
} from '@storywarden/core/database';
import type { AppendEventOptions, AuditEventEntry } from '../../domain/audit.types';
import { ROLL_EVENT_KINDS } from '../../domain/roll-events';
import { assertTurnTakesWrites } from '../../domain/turn-writes';
import { turnStatusSchema } from '../../domain/turn.types';
import { visibilitySchema, type TurnMetadata } from '@storywarden/shared/domain';
import {
  EventLogRepository,
  type FindLatestEventInput,
  type ListLatestEventsInput
} from '../../application/ports/event-log.repository';

const turnMetadataRow = {
  label: 'event turn',
  row: z.object({
    id: z.string(),
    sessionId: z.string(),
    policyVersionId: z.number().int(),
    status: turnStatusSchema,
    sessionStatus: z.enum(['open', 'closed'])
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

// The events the owner audit lists, as `isInOwnerAudit` in the domain says: every roll, whatever
// its visibility, and every other non-public event.
const IN_OWNER_AUDIT = or(
  inArray(eventLog.kind, [...ROLL_EVENT_KINDS]),
  ne(eventLog.visibility, 'public')
);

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
    { visibility, turn, settlesFailedTurn = false }: AppendEventOptions
  ): number {
    const insert = (): number => {
      const result = runStatement(
        this.db.insert(eventLog).values({
          sessionId,
          kind,
          payloadJson: JSON.stringify(payload),
          visibility,
          turnId: turn?.turnId ?? null,
          policyVersionId: turn?.policyVersionId ?? null
        })
      );

      return Number(result.lastInsertRowid);
    };

    if (!turn) {
      return insert();
    }

    // The check and the insert run in one transaction, a savepoint inside a handler's, so another
    // process cannot end the turn or its session between them.
    return runInTransaction(this.db, () => {
      this.checkTurnTakesWrite(sessionId, turn, settlesFailedTurn);

      return insert();
    });
  }

  override checkTurn(sessionId: string, turn: TurnMetadata): void {
    this.checkTurnTakesWrite(sessionId, turn, false);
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
        .where(and(eq(eventLog.sessionId, sessionId), IN_OWNER_AUDIT))
        .orderBy(eventLog.id),
      eventRow
    ).map(toAuditEventEntry);
  }

  override listOwnerAuditOfTurn(sessionId: string, turnId: string): AuditEventEntry[] {
    return selectRows(
      this.db
        .select(EVENT_COLUMNS)
        .from(eventLog)
        .where(and(eq(eventLog.sessionId, sessionId), eq(eventLog.turnId, turnId), IN_OWNER_AUDIT))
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

  override listLatest(
    sessionId: string,
    { kinds, limit }: ListLatestEventsInput
  ): AuditEventEntry[] {
    return selectRows(
      this.db
        .select(EVENT_COLUMNS)
        .from(eventLog)
        .where(and(eq(eventLog.sessionId, sessionId), inArray(eventLog.kind, [...kinds])))
        .orderBy(desc(eventLog.id))
        .limit(limit),
      eventRow
    ).map(toAuditEventEntry);
  }

  override findLatest(
    sessionId: string,
    { kinds, turnId }: FindLatestEventInput
  ): AuditEventEntry | null {
    const row = selectRow(
      this.db
        .select(EVENT_COLUMNS)
        .from(eventLog)
        .where(
          and(
            eq(eventLog.sessionId, sessionId),
            inArray(eventLog.kind, [...kinds]),
            turnId === undefined ? undefined : eq(eventLog.turnId, turnId)
          )
        )
        .orderBy(desc(eventLog.id))
        .limit(1),
      eventRow
    );

    return row ? toAuditEventEntry(row) : null;
  }

  /**
   * Checks that the turn is a turn of the session, under the policy version it started with, and
   * that it takes the write (`assertTurnTakesWrites`). The read of `sessions` only checks its
   * status; the event log never writes it.
   */
  private checkTurnTakesWrite(
    sessionId: string,
    turn: TurnMetadata,
    settlesFailedTurn: boolean
  ): void {
    const stored = selectRow(
      this.db
        .select({
          id: turns.id,
          sessionId: turns.sessionId,
          policyVersionId: turns.policyVersionId,
          status: turns.status,
          sessionStatus: sessions.status
        })
        .from(turns)
        .innerJoin(sessions, eq(sessions.id, turns.sessionId))
        .where(eq(turns.id, turn.turnId)),
      turnMetadataRow
    );

    if (!stored) {
      throw new Error(`Cannot append event for missing turn ${turn.turnId}`);
    }

    if (stored.sessionId !== sessionId) {
      throw new Error(`Cannot append event for turn ${turn.turnId} in another session`);
    }

    if (stored.policyVersionId !== turn.policyVersionId) {
      throw new Error(
        `Cannot append event with policy version ${turn.policyVersionId} for turn ${turn.turnId}`
      );
    }

    assertTurnTakesWrites(
      {
        turnId: stored.id,
        status: stored.status,
        sessionId: stored.sessionId,
        sessionStatus: stored.sessionStatus
      },
      settlesFailedTurn
    );
  }
}
