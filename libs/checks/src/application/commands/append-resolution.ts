import type { EventLogRepository } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CheckResult } from '../../domain/check.types';
import { CheckVisibility } from '../../domain/value-objects/check-visibility';

/**
 * Logs `result` in the session's event log as `resolution_resolved`, each roll with the seed it
 * drew, in the turn in progress when there is one, and hidden from the players when its roll or
 * its target is hidden. It reads
 * `session.turn` only here, after the resolution: a request that fails never reads the turn.
 */
export function appendResolution(
  eventLog: EventLogRepository,
  session: SessionContext,
  result: CheckResult
): void {
  eventLog.append(session.sessionId, 'resolution_resolved', result, {
    visibility: CheckVisibility.ofEvent(result.rollVisibility, result.target.visibility),
    turn: session.turn
  });
}
