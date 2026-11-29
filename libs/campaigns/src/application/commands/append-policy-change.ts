import type { EventLogRepository } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';

/** A `policy_change` entry: a draft version written, or a version activated. */
export type PolicyChange =
  | { changeKind: 'version_created'; path: string; version: number }
  | { changeKind: 'version_activated'; version: number };

/**
 * Records a policy change in the session's owner audit, as `policy_change`. The entry carries no
 * turn: the owner changes the policy between turns.
 */
export function appendPolicyChange(
  eventLog: EventLogRepository,
  session: SessionContext,
  change: PolicyChange
): void {
  eventLog.append(session.sessionId, 'policy_change', change, {
    visibility: 'owner_audit',
    turn: undefined
  });
}
