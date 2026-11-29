import type { EventLogRepository } from '@storywarden/audit';
import { toErrorMessage } from '@storywarden/shared/util';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * Logs that the session's opening failed with `error`. The opening runs outside any turn, so the
 * entry carries none.
 */
export function logOpeningFailed(
  eventLog: Pick<EventLogRepository, 'append'>,
  sessionId: string,
  openingKind: OpeningKind,
  error: unknown
): void {
  eventLog.append(
    sessionId,
    'session_opening_failed',
    { openingKind, message: toErrorMessage(error) },
    { visibility: 'public', turn: undefined }
  );
}

/**
 * Logs that the session's wrap-up failed with `error`. The wrap-up runs outside any turn, so the
 * entry carries none.
 */
export function logWrapUpFailed(
  eventLog: Pick<EventLogRepository, 'append'>,
  sessionId: string,
  error: unknown
): void {
  eventLog.append(
    sessionId,
    'session_wrap_up_failed',
    { message: toErrorMessage(error) },
    { visibility: 'public', turn: undefined }
  );
}
