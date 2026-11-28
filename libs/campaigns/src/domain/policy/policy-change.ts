import { InvalidPolicyChangeError } from '../invalid-policy-change.error';
import { campaignPolicySchema, type CampaignPolicy } from './policy.types';

/**
 * `policy` with the field at `pathExpression` (dot-separated, such as `judgment.failForward`) set
 * to `value`. The path must name a field the policy has, not the schema version or the version, and
 * the changed policy must still be a valid policy; `policy` itself stays unchanged.
 */
export function withPolicyValue(
  policy: CampaignPolicy,
  pathExpression: string,
  value: unknown
): CampaignPolicy {
  const segments = pathExpression.split('.').filter(Boolean);

  if (segments.length === 0) {
    throw InvalidPolicyChangeError.emptyPath();
  }

  if (segments[0] === 'schemaVersion' || segments[0] === 'version') {
    throw InvalidPolicyChangeError.readOnlyPath(pathExpression);
  }

  const nextPolicy = structuredClone(policy) as Record<string, unknown>;
  let current: Record<string, unknown> = nextPolicy;

  for (const segment of segments.slice(0, -1)) {
    const child = current[segment];

    if (child === null || typeof child !== 'object' || Array.isArray(child)) {
      throw InvalidPolicyChangeError.invalidPath(pathExpression);
    }

    current = child as Record<string, unknown>;
  }

  const leaf = segments.at(-1);

  if (!leaf) {
    throw InvalidPolicyChangeError.emptyPath();
  }

  if (!(leaf in current)) {
    throw InvalidPolicyChangeError.invalidPath(pathExpression);
  }

  current[leaf] = value;

  return campaignPolicySchema.parse(nextPolicy);
}
