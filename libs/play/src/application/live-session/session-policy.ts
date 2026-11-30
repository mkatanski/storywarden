import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  ActivatePolicyVersionCommand,
  DiffPolicyVersionsQuery,
  DraftPolicyVersionCommand,
  GetActivePolicyQuery,
  buildGmEnginePolicy,
  buildGmPolicySummary,
  type PolicyChangeGuard
} from '@storywarden/campaigns';
import type { SessionPolicy } from '../api/handles.types';

/**
 * The campaign policy as a live session sees it, through the campaigns context's policy commands
 * and queries. `set` and `activate` record their `policy_change` events in the session; an
 * activated version applies from the next turn on. They run under `guard`, which the client that
 * changes the policy chooses: the TUI's owner has full control (`none`), an MCP client's model may
 * not lower the kid safety level (`kidSafetyFloor`).
 */
export function createSessionPolicy(
  buses: { commandBus: CommandBus; queryBus: QueryBus },
  session: SessionContext,
  guard: PolicyChangeGuard
): SessionPolicy {
  const { commandBus, queryBus } = buses;

  return {
    async show() {
      const policy = await queryBus.execute(new GetActivePolicyQuery(session));

      return {
        version: policy.version,
        enginePolicy: buildGmEnginePolicy(policy),
        policySummary: buildGmPolicySummary(policy)
      };
    },
    diff: (fromVersion, toVersion) =>
      queryBus.execute(new DiffPolicyVersionsQuery(session, fromVersion, toVersion)),
    async set(path, rawValue) {
      const draft = await commandBus.execute(
        new DraftPolicyVersionCommand(session, path, rawValue, guard)
      );

      return { version: draft.version };
    },
    async activate(version) {
      const policy = await commandBus.execute(
        new ActivatePolicyVersionCommand(session, version, guard)
      );

      return { version: policy.version };
    }
  };
}
