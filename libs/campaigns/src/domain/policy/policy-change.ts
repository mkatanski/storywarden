import { z } from 'zod';
import { InvalidPolicyChangeError } from '../invalid-policy-change.error';
import { campaignPolicySchema, type CampaignPolicy } from './policy.types';

/**
 * The fields a policy change may set, each by its dotted path (`section.field`, such as
 * `judgment.failForward`), read from the policy schema's sections so the list follows the schema.
 * The schema version and the version are no section, and no change may set them.
 */
export const SETTABLE_POLICY_PATHS: readonly string[] = Object.entries(
  campaignPolicySchema.shape
).flatMap(([section, schema]) =>
  schema instanceof z.ZodObject
    ? Object.keys(schema.shape).map((field) => `${section}.${field}`)
    : []
);

/** Names that lead from an object to its prototype instead of to a field of the policy. */
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * `policy` with the field at `pathExpression` (dot-separated, such as `judgment.failForward`) set
 * to `value`. The path must name a field the policy has, not the schema version or the version, and
 * the changed policy must still be a valid policy; `policy` itself stays unchanged.
 *
 * The path walks only the policy's own fields. A path is text from the owner or an MCP client's
 * model, and plain indexing would follow `__proto__` or `constructor.prototype` to
 * `Object.prototype` and set a field of every object in the process, before the schema could
 * refuse the result.
 */
export function withPolicyValue(
  policy: CampaignPolicy,
  pathExpression: string,
  value: unknown
): CampaignPolicy {
  const segments = pathExpression.split('.').filter(Boolean);
  const leaf = segments.at(-1);

  if (!leaf) {
    throw InvalidPolicyChangeError.emptyPath();
  }

  if (segments[0] === 'schemaVersion' || segments[0] === 'version') {
    throw InvalidPolicyChangeError.readOnlyPath(pathExpression);
  }

  if (segments.some((segment) => PROTOTYPE_KEYS.has(segment))) {
    throw InvalidPolicyChangeError.invalidPath(pathExpression);
  }

  const nextPolicy: Record<string, unknown> = structuredClone(policy);
  let current = nextPolicy;

  for (const segment of segments.slice(0, -1)) {
    const child = Object.hasOwn(current, segment) ? current[segment] : undefined;

    if (!isRecord(child)) {
      throw InvalidPolicyChangeError.invalidPath(pathExpression);
    }

    current = child;
  }

  if (!Object.hasOwn(current, leaf)) {
    throw InvalidPolicyChangeError.invalidPath(pathExpression);
  }

  current[leaf] = value;

  return campaignPolicySchema.parse(nextPolicy);
}
