import type { StartedTurn, TurnRecord } from '../../domain/turn.types';

export type StartTurnInput = { sessionId: string; policyVersionId: number };

/**
 * A turn begun with the player's input completes with its input and response events; an implicit
 * turn, which a tool call opened outside any begun turn, completes with neither.
 */
export type CompleteTurnInput = {
  id: string;
  playerInputEventId?: number;
  gmResponseEventId?: number;
};

export type RecordGmResponseEventIdInput = { id: string; gmResponseEventId: number };

export type FailTurnInput = {
  id: string;
  playerInputEventId?: number | null;
  gmResponseEventId?: number | null;
};

/**
 * The turns of every session. A turn links the player input and the GM response events, and pins
 * the policy version that was active when it started.
 */
export abstract class TurnRepository {
  abstract start(input: StartTurnInput): StartedTurn;
  abstract complete(input: CompleteTurnInput): void;
  abstract recordGmResponseEventId(input: RecordGmResponseEventIdInput): void;
  /** Marks an in-progress turn failed; a string is the turn id. */
  abstract fail(input: string | FailTurnInput): void;
  abstract get(id: string): TurnRecord | null;
  abstract getLatestForSession(sessionId: string): TurnRecord | null;
  /** The session's turns still in progress, in the order they started. */
  abstract listInProgress(sessionId: string): TurnRecord[];
}
