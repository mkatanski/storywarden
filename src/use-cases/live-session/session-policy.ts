import {
  type createPolicyService,
  buildGmEnginePolicy,
  buildGmPolicySummary
} from '#domains/campaign/index.js';
import type { SessionPolicy } from '../api/handles.js';

type PolicyService = ReturnType<typeof createPolicyService>;

/**
 * The campaign policy as a live session sees it. `set` and `activate` record their
 * `policy_change` events through the policy service; an activated version applies from the next
 * turn on.
 */
export function createSessionPolicy(policyService: PolicyService): SessionPolicy {
  return {
    show() {
      const policy = policyService.showActivePolicy();

      return {
        version: policy.version,
        enginePolicy: buildGmEnginePolicy(policy),
        policySummary: buildGmPolicySummary(policy)
      };
    },
    diff: (fromVersion, toVersion) => policyService.diffVersions(fromVersion, toVersion),
    set: (path, rawValue) => ({ version: policyService.setValue(path, rawValue).version }),
    activate: (version) => ({ version: policyService.activateVersion(version).version })
  };
}
