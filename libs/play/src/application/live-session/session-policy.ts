import type { SessionContext } from '@storywarden/shared/domain';
import {
  type PolicyService,
  buildGmEnginePolicy,
  buildGmPolicySummary
} from '@storywarden/campaigns';
import type { SessionPolicy } from '../api/handles.types';

/**
 * The campaign policy as a live session sees it. `set` and `activate` record their
 * `policy_change` events in the session through the policy service; an activated version applies
 * from the next turn on.
 */
export function createSessionPolicy(
  policyService: PolicyService,
  session: () => SessionContext
): SessionPolicy {
  return {
    show() {
      const policy = policyService.showActivePolicy(session());

      return {
        version: policy.version,
        enginePolicy: buildGmEnginePolicy(policy),
        policySummary: buildGmPolicySummary(policy)
      };
    },
    diff: (fromVersion, toVersion) => policyService.diffVersions(session(), fromVersion, toVersion),
    set: (path, rawValue) => ({
      version: policyService.setValue(session(), path, rawValue).version
    }),
    activate: (version) => ({ version: policyService.activateVersion(session(), version).version })
  };
}
