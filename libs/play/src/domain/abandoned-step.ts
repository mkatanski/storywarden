import type { LifecycleStep } from './lifecycle-step';

/**
 * The entries one step of the session's lifecycle logs, by the kinds they are stored with: the one
 * that begins it, the ones that record and fail it, and the one that closes it when the process
 * that began it stopped first.
 */
export type LifecycleStepEntries = {
  readonly started: string;
  readonly completed: string;
  readonly failed: string;
  readonly abandoned: string;
};

/** The kinds of the steps of the session's lifecycle. */
export const LIFECYCLE_STEP_KINDS: readonly LifecycleStep['kind'][] = [
  'session_opening',
  'session_wrap_up'
];

export const LIFECYCLE_STEP_ENTRIES: Readonly<Record<LifecycleStep['kind'], LifecycleStepEntries>> =
  {
    session_opening: {
      started: 'session_opening_started',
      completed: 'session_opening_completed',
      failed: 'session_opening_failed',
      abandoned: 'session_opening_abandoned'
    },
    session_wrap_up: {
      started: 'session_wrap_up_started',
      completed: 'session_wrap_up_completed',
      failed: 'session_wrap_up_failed',
      abandoned: 'session_wrap_up_abandoned'
    }
  };

/** Every entry kind of a step, whose newest in the log tells whether the step is still begun. */
export function stepEntryKinds(kind: LifecycleStep['kind']): string[] {
  const { started, completed, failed, abandoned } = LIFECYCLE_STEP_ENTRIES[kind];

  return [started, completed, failed, abandoned];
}

/** A log entry, as far as the rule reads it. */
type LoggedEntry = { readonly eventId: number; readonly kind: string };

/** The entry that closes a step the log leaves begun, logged for the owner's audit. */
export type AbandonedStepEntry = {
  readonly kind: string;
  readonly payload: { readonly startedEventId: number; readonly message: string };
};

const ABANDONED_MESSAGES: Record<LifecycleStep['kind'], string> = {
  session_opening:
    'The process that began the opening stopped before the opening was recorded or failed, so ' +
    'it was closed when the session was opened again.',
  // Unlike a wrap-up that fails, an abandoned one does not end the session: the player who opens
  // it again came back to play.
  session_wrap_up:
    'The process that began the wrap-up stopped before the wrap-up was recorded or failed, so ' +
    'it was closed when the session was opened again; the session stays open.'
};

/**
 * The entry that closes the step of `kind` when the session's log leaves it begun: when `newest`,
 * the newest of the step's entries, is the one that begins it, with no record, failure or
 * abandonment after it. It names the entry that began the step. Null when the step ended.
 */
export function abandonedStepEntry(
  kind: LifecycleStep['kind'],
  newest: LoggedEntry | null
): AbandonedStepEntry | null {
  const { started, abandoned } = LIFECYCLE_STEP_ENTRIES[kind];

  if (newest?.kind !== started) {
    return null;
  }

  return {
    kind: abandoned,
    payload: { startedEventId: newest.eventId, message: ABANDONED_MESSAGES[kind] }
  };
}
