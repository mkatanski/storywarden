import type { GameDb } from '../database.js';
import type { OwnerAuditEntry, Visibility } from '../../audit/types.js';

type TurnRecord = {
  id: string;
  sessionId: string;
  policyVersionId: number;
};

type EventRecord = {
  id: number;
  sessionId: string;
  turnId: string | null;
  policyVersionId: number | null;
};

function getTurn(db: GameDb, turnId: string): TurnRecord | undefined {
  return db
    .prepare(
      `SELECT
           id,
           session_id AS sessionId,
           policy_version_id AS policyVersionId
         FROM turns
         WHERE id = ?`
    )
    .get(turnId) as TurnRecord | undefined;
}

function getEvent(db: GameDb, eventId: number): EventRecord | undefined {
  return db
    .prepare(
      `SELECT
           id,
           session_id AS sessionId,
           turn_id AS turnId,
           policy_version_id AS policyVersionId
         FROM event_log
         WHERE id = ?`
    )
    .get(eventId) as EventRecord | undefined;
}

function validateEventLink(
  label: 'event' | 'outcome event',
  event: EventRecord,
  turn: TurnRecord
): void {
  if (event.sessionId !== turn.sessionId) {
    throw new Error(`Cannot attach explanation to ${label} ${event.id} from another session`);
  }

  if (event.turnId !== turn.id) {
    throw new Error(
      `Cannot attach explanation to ${label} ${event.id} not linked to turn ${turn.id}`
    );
  }

  if (event.policyVersionId !== turn.policyVersionId) {
    throw new Error(
      `Cannot attach explanation to ${label} ${event.id} from policy version ${String(event.policyVersionId)}`
    );
  }
}

function parseStateIdsJson(stateIdsJson: string | null): string[] {
  if (stateIdsJson === null) {
    throw new Error('Malformed turn_explanations.state_ids_json: expected JSON array of strings');
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(stateIdsJson) as unknown;
  } catch {
    throw new Error(`Malformed turn_explanations.state_ids_json: expected JSON array of strings`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Malformed turn_explanations.state_ids_json: expected JSON array of strings`);
  }

  return parsed.map((stateId, index) => {
    if (typeof stateId !== 'string' || stateId.trim().length === 0) {
      throw new Error(
        `Malformed turn_explanations.state_ids_json: stateIds[${index}] must be a non-empty string`
      );
    }

    return stateId;
  });
}

const EXPLANATION_COLUMNS = `
  explanation_ref AS explanationRef,
  event_log_id AS eventId,
  turn_explanations.turn_id AS turnId,
  turn_explanations.policy_version_id AS policyVersionId,
  turn_explanations.state_ids_json AS stateIdsJson,
  turn_explanations.visibility AS visibility,
  turn_explanations.decision_kind AS decisionKind,
  turn_explanations.summary AS summary,
  turn_explanations.outcome_event_id AS outcomeEventId,
  turn_explanations.created_at AS createdAt
`;

function hydrateOwnerAuditEntry(row: {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  stateIdsJson: string | null;
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId: number | null;
  createdAt: string;
}): OwnerAuditEntry {
  return {
    explanationRef: row.explanationRef,
    eventId: row.eventId,
    turnId: row.turnId,
    policyVersionId: row.policyVersionId,
    stateIds: parseStateIdsJson(row.stateIdsJson),
    visibility: row.visibility,
    decisionKind: row.decisionKind,
    summary: row.summary,
    outcomeEventId: row.outcomeEventId,
    createdAt: row.createdAt
  };
}

export function createExplanationRepository(db: GameDb) {
  const create = db.transaction(
    (input: {
      explanationRef: string;
      eventId: number;
      turnId: string;
      policyVersionId: number;
      stateIds: string[];
      visibility: Visibility;
      decisionKind: string;
      summary: string;
      outcomeEventId?: number | null;
    }) => {
      const turn = getTurn(db, input.turnId);

      if (!turn) {
        throw new Error(`Cannot create explanation for missing turn ${input.turnId}`);
      }

      if (turn.policyVersionId !== input.policyVersionId) {
        throw new Error(
          `Cannot create explanation for turn ${input.turnId} with policy version ${input.policyVersionId}`
        );
      }

      const event = getEvent(db, input.eventId);

      if (!event) {
        throw new Error(`Cannot create explanation for missing event ${input.eventId}`);
      }

      validateEventLink('event', event, turn);

      const existing = db
        .prepare(
          `SELECT explanation_ref AS explanationRef
         FROM turn_explanations
         WHERE event_log_id = ?`
        )
        .get(input.eventId) as { explanationRef: string } | undefined;

      if (existing) {
        throw new Error(
          `Cannot create duplicate explanation for event ${input.eventId}; existing explanation is ${existing.explanationRef}`
        );
      }

      if (input.outcomeEventId !== undefined && input.outcomeEventId !== null) {
        const outcomeEvent = getEvent(db, input.outcomeEventId);

        if (!outcomeEvent) {
          throw new Error(
            `Cannot create explanation with missing outcome event ${input.outcomeEventId}`
          );
        }

        validateEventLink('outcome event', outcomeEvent, turn);
      }

      db.prepare(
        `INSERT INTO turn_explanations (
         explanation_ref,
         event_log_id,
         turn_id,
         policy_version_id,
         state_ids_json,
         visibility,
         decision_kind,
         summary,
         outcome_event_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.explanationRef,
        input.eventId,
        input.turnId,
        input.policyVersionId,
        JSON.stringify(input.stateIds),
        input.visibility,
        input.decisionKind,
        input.summary,
        input.outcomeEventId ?? null
      );

      const row = db
        .prepare(
          `SELECT
           ${EXPLANATION_COLUMNS}
         FROM turn_explanations
         WHERE event_log_id = ?`
        )
        .get(input.eventId) as
        | {
            explanationRef: string;
            eventId: number;
            turnId: string;
            policyVersionId: number;
            stateIdsJson: string | null;
            visibility: Visibility;
            decisionKind: string;
            summary: string;
            outcomeEventId: number | null;
            createdAt: string;
          }
        | undefined;

      if (!row) {
        throw new Error(`Failed to load explanation for event ${input.eventId}`);
      }

      return hydrateOwnerAuditEntry(row);
    }
  );

  return {
    create(input: {
      explanationRef: string;
      eventId: number;
      turnId: string;
      policyVersionId: number;
      stateIds: string[];
      visibility: Visibility;
      decisionKind: string;
      summary: string;
      outcomeEventId?: number | null;
    }): OwnerAuditEntry {
      return create(input);
    },
    listBySession(sessionId: string): OwnerAuditEntry[] {
      const rows = db
        .prepare(
          `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           JOIN turns ON turns.id = turn_explanations.turn_id
           WHERE turns.session_id = ?
           ORDER BY turn_explanations.created_at DESC,
             turn_explanations.event_log_id DESC`
        )
        .all(sessionId) as Array<{
        explanationRef: string;
        eventId: number;
        turnId: string;
        policyVersionId: number;
        stateIdsJson: string | null;
        visibility: Visibility;
        decisionKind: string;
        summary: string;
        outcomeEventId: number | null;
        createdAt: string;
      }>;

      return rows.map(hydrateOwnerAuditEntry);
    },
    listByTurn(turnId: string): OwnerAuditEntry[] {
      const rows = db
        .prepare(
          `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           WHERE turn_id = ?
           ORDER BY created_at ASC,
             event_log_id ASC`
        )
        .all(turnId) as Array<{
        explanationRef: string;
        eventId: number;
        turnId: string;
        policyVersionId: number;
        stateIdsJson: string | null;
        visibility: Visibility;
        decisionKind: string;
        summary: string;
        outcomeEventId: number | null;
        createdAt: string;
      }>;

      return rows.map(hydrateOwnerAuditEntry);
    }
  };
}
