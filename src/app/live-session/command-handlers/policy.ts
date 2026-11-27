import type { createPolicyService } from '#domains/campaign/policy/policy-service.js';
import {
  buildGmEnginePolicy,
  buildGmPolicySummary
} from '#domains/campaign/policy/policy-summary.js';
import type { LiveCommandHandler, SessionInputResult } from '../types.js';

type PolicyService = ReturnType<typeof createPolicyService>;

export type PolicyCommandDeps = {
  policyService: PolicyService;
};

type PolicyAction = (policyService: PolicyService, rest: string[]) => SessionInputResult;

const POLICY_USAGE =
  'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>';

/** `/policy show`: the active policy as a compact engine policy and summary. */
function showActivePolicy(policyService: PolicyService): SessionInputResult {
  const policy = policyService.showActivePolicy();
  const enginePolicy = buildGmEnginePolicy(policy);
  const policySummary = buildGmPolicySummary(policy);

  return {
    output: `Policy v${policy.version} (active):\n${JSON.stringify(
      {
        version: policy.version,
        enginePolicy,
        policySummary
      },
      null,
      2
    )}`
  };
}

/** `/policy diff <from> <to>`: the changes between two policy versions. */
function diffPolicyVersions(policyService: PolicyService, rest: string[]): SessionInputResult {
  const [fromRaw, toRaw] = rest;
  const fromVersion = Number(fromRaw);
  const toVersion = Number(toRaw);

  if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
    return {
      output: POLICY_USAGE
    };
  }

  const diff = policyService.diffVersions(fromVersion, toVersion);

  return {
    output: `Policy diff ${fromVersion} -> ${toVersion}:\n${JSON.stringify(diff, null, 2)}`
  };
}

/** `/policy set <path> <value>`: writes a new draft policy version with one value changed. */
function setPolicyValue(policyService: PolicyService, rest: string[]): SessionInputResult {
  const [pathExpression, ...valueParts] = rest;
  const rawValue = valueParts.join(' ').trim();

  if (!pathExpression || !rawValue) {
    return {
      output: POLICY_USAGE
    };
  }

  const draft = policyService.setValue(pathExpression, rawValue);

  return {
    output: `Policy draft created: v${draft.version}`
  };
}

/** `/policy activate <version>`: activates a policy version from the next turn on. */
function activatePolicyVersion(policyService: PolicyService, rest: string[]): SessionInputResult {
  const version = Number(rest[0]);

  if (!Number.isInteger(version)) {
    return {
      output: POLICY_USAGE
    };
  }

  policyService.activateVersion(version);

  return {
    output: `Policy v${version} activated for the next turn.`
  };
}

const policyActions: ReadonlyMap<string, PolicyAction> = new Map<string, PolicyAction>([
  ['show', showActivePolicy],
  ['diff', diffPolicyVersions],
  ['set', setPolicyValue],
  ['activate', activatePolicyVersion]
]);

/** `/policy <action> ...`: dispatches to the action handler, or prints the usage. */
export function createPolicyCommandHandler(deps: PolicyCommandDeps): LiveCommandHandler {
  const { policyService } = deps;

  return (args) => {
    const [action, ...rest] = args;
    const handleAction = policyActions.get(action);

    return handleAction
      ? handleAction(policyService, rest)
      : {
          output: POLICY_USAGE
        };
  };
}
