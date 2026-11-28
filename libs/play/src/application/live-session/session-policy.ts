import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  ActivatePolicyVersionCommand,
  DiffPolicyVersionsQuery,
  DraftPolicyVersionCommand,
  GetActivePolicyQuery,
  buildGmEnginePolicy,
  buildGmPolicySummary
} from '@storywarden/campaigns';
import type { SessionPolicy } from '../api/handles.types';

/**
 * The campaign policy as a live session sees it, through the campaigns context's policy commands
 * and queries. `set` and `activate` record their `policy_change` events in the session; an
 * activated version applies from the next turn on.
 */
export function createSessionPolicy(
  buses: { commandBus: CommandBus; queryBus: QueryBus },
  session: SessionContext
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
        new DraftPolicyVersionCommand(session, path, rawValue)
      );

      return { version: draft.version };
    },
    async activate(version) {
      const policy = await commandBus.execute(new ActivatePolicyVersionCommand(session, version));

      return { version: policy.version };
    }
  };
}
