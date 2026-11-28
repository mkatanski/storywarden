import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativeRef } from './types';

type VisibilityPolicyDefinition = {
  defaultVisibility: Visibility;
  allowVisibilityOverride?: boolean;
  allowedVisibilityOverrides?: Visibility[];
};

function assertVisibilityAllowed(definition: VisibilityPolicyDefinition, requested: Visibility) {
  if (requested === definition.defaultVisibility) {
    return;
  }

  if (definition.allowedVisibilityOverrides !== undefined) {
    if (!definition.allowedVisibilityOverrides.includes(requested)) {
      throw new Error('Invalid visibility override for kind');
    }

    return;
  }

  if (definition.allowVisibilityOverride !== true) {
    throw new Error('Invalid visibility override for kind');
  }
}

function defaultVisibility(requested: Visibility | undefined) {
  return requested ?? 'public';
}

/** The kind's default visibility, or the requested override if the kind allows it. */
export function resolveVisibility(
  requested: Visibility | undefined,
  definition: VisibilityPolicyDefinition | null
) {
  if (!definition) {
    return defaultVisibility(requested);
  }

  const visibility = requested ?? definition.defaultVisibility;
  assertVisibilityAllowed(definition, visibility);
  return visibility;
}

export function refKindAllowed(
  allowedKinds: readonly NarrativeRef['kind'][],
  ref: NarrativeRef | undefined
) {
  return !ref || allowedKinds.includes(ref.kind);
}

export function assertRoleRefKind(
  role: 'source' | 'target' | 'subject',
  kindId: string,
  allowedKinds: readonly NarrativeRef['kind'][],
  ref: NarrativeRef | undefined
) {
  if (!ref || allowedKinds.includes(ref.kind)) {
    return;
  }

  throw new Error(`Invalid ${role} ref kind "${ref.kind}" for ${kindId}`);
}
