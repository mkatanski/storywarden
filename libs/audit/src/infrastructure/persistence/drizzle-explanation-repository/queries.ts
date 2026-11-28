import { asc, desc, eq } from 'drizzle-orm';
import { selectRows, turnExplanations, turns, type DrizzleDb } from '@storywarden/core/database';
import type { OwnerAuditEntry } from '../../../domain/audit.types';
import { EXPLANATION_COLUMNS, explanationRow, hydrateOwnerAuditEntry } from './rows';

/** Explanation reads. */
export class ExplanationQueries {
  constructor(private readonly db: DrizzleDb) {}

  listBySession(sessionId: string): OwnerAuditEntry[] {
    return selectRows(
      this.db
        .select(EXPLANATION_COLUMNS)
        .from(turnExplanations)
        .innerJoin(turns, eq(turns.id, turnExplanations.turnId))
        .where(eq(turns.sessionId, sessionId))
        .orderBy(desc(turnExplanations.createdAt), desc(turnExplanations.eventLogId)),
      explanationRow
    ).map(hydrateOwnerAuditEntry);
  }

  listByTurn(turnId: string): OwnerAuditEntry[] {
    return selectRows(
      this.db
        .select(EXPLANATION_COLUMNS)
        .from(turnExplanations)
        .where(eq(turnExplanations.turnId, turnId))
        .orderBy(asc(turnExplanations.createdAt), asc(turnExplanations.eventLogId)),
      explanationRow
    ).map(hydrateOwnerAuditEntry);
  }
}
