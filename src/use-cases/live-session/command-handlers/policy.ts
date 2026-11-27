import type { SessionHandle, SessionPolicy } from '../../api/handles.js';
import type { LiveCommandHandler, SessionInputResult } from '../types.js';

type PolicyAction = (policy: SessionPolicy, rest: string[]) => SessionInputResult;

const POLICY_USAGE =
  'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>';

/** `/policy show`: the active policy as a compact engine policy and summary. */
function showActivePolicy(policy: SessionPolicy): SessionInputResult {
  const { version, enginePolicy, policySummary } = policy.show();

  return {
    output: `Policy v${version} (active):\n${JSON.stringify(
      {
        version,
        enginePolicy,
        policySummary
      },
      null,
      2
    )}`
  };
}

/** `/policy diff <from> <to>`: the changes between two policy versions. */
function diffPolicyVersions(policy: SessionPolicy, rest: string[]): SessionInputResult {
  const [fromRaw, toRaw] = rest;
  const fromVersion = Number(fromRaw);
  const toVersion = Number(toRaw);

  if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
    return {
      output: POLICY_USAGE
    };
  }

  const diff = policy.diff(fromVersion, toVersion);

  return {
    output: `Policy diff ${fromVersion} -> ${toVersion}:\n${JSON.stringify(diff, null, 2)}`
  };
}

/** `/policy set <path> <value>`: writes a new draft policy version with one value changed. */
function setPolicyValue(policy: SessionPolicy, rest: string[]): SessionInputResult {
  const [pathExpression, ...valueParts] = rest;
  const rawValue = valueParts.join(' ').trim();

  if (!pathExpression || !rawValue) {
    return {
      output: POLICY_USAGE
    };
  }

  const draft = policy.set(pathExpression, rawValue);

  return {
    output: `Policy draft created: v${draft.version}`
  };
}

/** `/policy activate <version>`: activates a policy version from the next turn on. */
function activatePolicyVersion(policy: SessionPolicy, rest: string[]): SessionInputResult {
  const version = Number(rest[0]);

  if (!Number.isInteger(version)) {
    return {
      output: POLICY_USAGE
    };
  }

  policy.activate(version);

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

/** Transitional `/policy <action> ...` adapter over the session policy, or prints the usage. */
export function createPolicyCommandHandler(
  session: Pick<SessionHandle, 'policy'>
): LiveCommandHandler {
  return (args) => {
    const [action, ...rest] = args;
    const handleAction = policyActions.get(action);

    return handleAction
      ? handleAction(session.policy, rest)
      : {
          output: POLICY_USAGE
        };
  };
}
