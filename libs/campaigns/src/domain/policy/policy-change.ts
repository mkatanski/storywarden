import { z } from 'zod';
import { InvalidPolicyChangeError } from '../invalid-policy-change.error';
import { campaignPolicySchema, type CampaignPolicy } from './policy.types';

/** A section of the policy, or a field of one, that a change may set. */
type SettableTarget = {
  section: string;
  /** Null when the change sets the whole section. */
  field: string | null;
  /** The values it takes, in the words of the error that refuses another value. */
  accepted: string;
};

/** The values a field of the policy takes, read from its schema. */
function describeValues(schema: z.ZodType): string {
  if (schema instanceof z.ZodEnum) {
    return `one of: ${schema.options.join(', ')}`;
  }

  if (schema instanceof z.ZodBoolean) {
    return 'true or false';
  }

  if (schema instanceof z.ZodString && schema.minLength !== null) {
    return `a text of at least ${String(schema.minLength)} characters`;
  }

  return `a value of type ${schema.type}`;
}

/**
 * Each section of the policy schema and each field of a section, by its dotted path (`tone`,
 * `tone.npcWarmth`): the paths a change may set, and no other. The schema version and the version
 * are no section, and no change may set them. A path is text from the owner or an MCP client's
 * model, and a Map answers only for its own keys, so `__proto__` or `constructor.prototype` names
 * no path and never reaches `Object.prototype`.
 */
const SETTABLE_TARGETS: ReadonlyMap<string, SettableTarget> = new Map(
  Object.entries(campaignPolicySchema.shape).flatMap(
    ([section, schema]): [string, SettableTarget][] => {
      if (!(schema instanceof z.ZodObject)) {
        return [];
      }

      const fields = Object.entries(schema.shape).map(
        ([field, fieldSchema]: [string, z.ZodType]) => ({
          field,
          accepted: describeValues(fieldSchema)
        })
      );
      const sectionFields = fields.map(({ field, accepted }) => `${field} (${accepted})`);

      return [
        [section, { section, field: null, accepted: `an object with ${sectionFields.join(', ')}` }],
        ...fields.map(({ field, accepted }): [string, SettableTarget] => [
          `${section}.${field}`,
          { section, field, accepted }
        ])
      ];
    }
  )
);

/**
 * The fields a policy change may set, each by its dotted path (`section.field`, such as
 * `judgment.failForward`), read from the policy schema's sections so the list follows the schema.
 */
export const SETTABLE_POLICY_PATHS: readonly string[] = [...SETTABLE_TARGETS.entries()]
  .filter(([, { field }]) => field !== null)
  .map(([path]) => path);

/**
 * The section or field at `pathExpression` (dot-separated, such as `judgment.failForward`), which
 * must be one a change may set: not empty, not the schema version or the version, and one the
 * policy has.
 */
function settableTarget(pathExpression: string): SettableTarget {
  const segments = pathExpression.split('.').filter(Boolean);

  if (segments.length === 0) {
    throw InvalidPolicyChangeError.emptyPath();
  }

  if (segments[0] === 'schemaVersion' || segments[0] === 'version') {
    throw InvalidPolicyChangeError.readOnlyPath(pathExpression);
  }

  const target = SETTABLE_TARGETS.get(segments.join('.'));

  if (!target) {
    throw InvalidPolicyChangeError.invalidPath(pathExpression);
  }

  return target;
}

/**
 * The values the section or field at `pathExpression` takes, read from the policy schema, for an
 * error that refuses a value to name them: `one of: cold, neutral, warm`, `true or false`. Refuses
 * a path no change may set, as `withPolicyValue` does, so a caller that checks a value before it
 * sets one refuses a wrong path first.
 */
export function acceptedPolicyValues(pathExpression: string): string {
  return settableTarget(pathExpression).accepted;
}

/**
 * `policy` with the section or field at `pathExpression` (dot-separated, such as
 * `judgment.failForward`) set to `value`. The path must be one a change may set, and the changed
 * policy must still be a valid policy; a value the schema refuses fails with the values the path
 * takes. `policy` itself stays unchanged.
 */
export function withPolicyValue(
  policy: CampaignPolicy,
  pathExpression: string,
  value: unknown
): CampaignPolicy {
  const { section, field, accepted } = settableTarget(pathExpression);
  const sections: Record<string, unknown> = policy;
  // A section is an object, so a field's change copies its section with the field replaced.
  const nextSection =
    field === null ? value : Object.assign({}, sections[section], { [field]: value });
  const parsed = campaignPolicySchema.safeParse({ ...sections, [section]: nextSection });

  if (!parsed.success) {
    throw InvalidPolicyChangeError.invalidValue(pathExpression, accepted, parsed.error);
  }

  return parsed.data;
}
