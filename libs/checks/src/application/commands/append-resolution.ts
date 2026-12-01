import { RESOLUTION_RESOLVED, type EventLogRepository } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CheckResult } from '../../domain/check.types';
import { CheckVisibility } from '../../domain/value-objects/check-visibility';

/**
 * Logs `result` in the session's event log as `resolution_resolved`, each roll with the seed it
 * drew and its `rollAlgorithm`, which together reproduce its dice, in the turn in progress when
 * there is one, and hidden from the players when its roll or its target is hidden. The owner audit
 * lists it either way, as every roll. It reads `session.turn` only here, after the resolution: a
 * request that fails never reads the turn.
 */
export function appendResolution(
  eventLog: EventLogRepository,
  session: SessionContext,
  result: CheckResult
): void {
  eventLog.append(session.sessionId, RESOLUTION_RESOLVED, result, {
    visibility: CheckVisibility.ofEvent(result.rollVisibility, result.target.visibility),
    turn: session.turn
  });
}
