import type { Visibility } from '@storywarden/shared/domain';
import { formatJsonSchemaErrors, type JsonSchemaValidator } from '@storywarden/shared/util';
import { NarrativeKindViolationError } from './narrative-kind-violation.error';
import type { NarrativeDefinitionsDocument, NarrativeRefKind } from './narrative.types';
import type { TypedRef } from './value-objects/typed-ref';

export type RelationshipKindDefinition = NarrativeDefinitionsDocument['relationshipKinds'][number];
export type ConsequenceKindDefinition = NarrativeDefinitionsDocument['consequenceKinds'][number];
export type ThreadKindDefinition = NarrativeDefinitionsDocument['threadKinds'][number];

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
      throw NarrativeKindViolationError.visibilityOverride();
    }

    return;
  }

  if (definition.allowVisibilityOverride !== true) {
    throw NarrativeKindViolationError.visibilityOverride();
  }
}

/**
 * The kind's default visibility, or the requested override if the kind allows it. Without a
 * definition, the requested visibility, or `public`.
 */
function resolveVisibility(
  requested: Visibility | undefined,
  definition: VisibilityPolicyDefinition | null
): Visibility {
  if (!definition) {
    return requested ?? 'public';
  }

  const visibility = requested ?? definition.defaultVisibility;
  assertVisibilityAllowed(definition, visibility);
  return visibility;
}

function refKindAllowed(allowedKinds: readonly NarrativeRefKind[], ref: TypedRef | undefined) {
  return !ref || ref.isOneOf(allowedKinds);
}

function assertRoleRefKind(
  role: 'source' | 'target' | 'subject',
  kindLabel: string,
  allowedKinds: readonly NarrativeRefKind[],
  ref: TypedRef | undefined
) {
  if (!ref || ref.isOneOf(allowedKinds)) {
    return;
  }

  throw NarrativeKindViolationError.roleRefKind(role, kindLabel, ref.kind);
}

/**
 * A relationship kind, with the rules its definition sets: the ref kinds of its endpoints, whether
 * it has a direction, the values it takes and its visibility. A campaign whose module defines no
 * narrative kinds has no definition, and then every relationship passes.
 */
export class RelationshipKind {
  constructor(
    readonly id: string,
    private readonly definition: RelationshipKindDefinition | null
  ) {}

  /**
   * The endpoints in the order the relationship stores them, after checking their ref kinds. A
   * non-directional relationship is stored in one canonical order, so either direction finds the
   * same relationship.
   */
  endpoints(source: TypedRef, target: TypedRef): { source: TypedRef; target: TypedRef } {
    const { definition } = this;

    if (!definition) {
      return { source, target };
    }

    const directAllowed =
      refKindAllowed(definition.sourceKinds, source) &&
      refKindAllowed(definition.targetKinds, target);

    if (definition.directional) {
      if (!directAllowed) {
        const label = `relationship kind "${this.id}"`;

        assertRoleRefKind('source', label, definition.sourceKinds, source);
        assertRoleRefKind('target', label, definition.targetKinds, target);
      }

      return { source, target };
    }

    const reverseAllowed =
      refKindAllowed(definition.sourceKinds, target) &&
      refKindAllowed(definition.targetKinds, source);

    if (!directAllowed && !reverseAllowed) {
      throw NarrativeKindViolationError.endpointKinds(this.id, source.kind, target.kind);
    }

    if (directAllowed && reverseAllowed) {
      return source.compare(target) <= 0 ? { source, target } : { source: target, target: source };
    }

    return directAllowed ? { source, target } : { source: target, target: source };
  }

  /** Checks a strength or rank against the kind's value mode. */
  assertValues(values: { strengthValue?: number; rankKey?: string }): void {
    const { definition } = this;

    if (!definition) {
      return;
    }

    switch (definition.valueMode) {
      case 'none':
        if (values.strengthValue !== undefined || values.rankKey !== undefined) {
          throw NarrativeKindViolationError.valuesNotAllowed(this.id);
        }
        return;
      case 'integer':
        if (values.rankKey !== undefined) {
          throw NarrativeKindViolationError.valueNotAllowed(this.id, 'rankKey');
        }

        if (values.strengthValue !== undefined && !Number.isInteger(values.strengthValue)) {
          throw NarrativeKindViolationError.integerStrength(this.id);
        }
        return;
      case 'rank':
        if (values.strengthValue !== undefined) {
          throw NarrativeKindViolationError.valueNotAllowed(this.id, 'strengthValue');
        }
        return;
    }
  }

  /** The visibility of a new relationship of this kind. */
  visibility(requested: Visibility | undefined): Visibility {
    return resolveVisibility(requested, this.definition);
  }
}

/**
 * A consequence kind, with the rules its definition sets: the ref kinds of its subject and target,
 * its scopes, the schema of its detail and its visibility. Without a definition every consequence
 * passes.
 */
export class ConsequenceKind {
  constructor(
    readonly id: string,
    private readonly definition: ConsequenceKindDefinition | null,
    private readonly detailSchema: JsonSchemaValidator | undefined
  ) {}

  assertRefs(subject: TypedRef | undefined, target: TypedRef | undefined): void {
    if (!this.definition) {
      return;
    }

    const label = `consequence kind "${this.id}"`;

    assertRoleRefKind('subject', label, this.definition.subjectKinds, subject);
    assertRoleRefKind('target', label, this.definition.targetKinds, target);
  }

  assertScope(scope: 'scene' | 'session' | 'campaign'): void {
    if (this.definition && !this.definition.scopes.includes(scope)) {
      throw NarrativeKindViolationError.scope(this.id, scope);
    }
  }

  /** Checks the detail against the schema the kind names. */
  assertDetail(detail: Record<string, unknown>): void {
    const { definition } = this;

    if (!definition) {
      return;
    }

    const validate = this.detailSchema;

    if (!validate) {
      throw NarrativeKindViolationError.missingDetailSchema(this.id, definition.detailSchema);
    }

    if (validate(detail)) {
      return;
    }

    throw NarrativeKindViolationError.detail(this.id, formatJsonSchemaErrors(validate.errors));
  }

  /** The visibility of a new consequence of this kind. */
  visibility(requested: Visibility | undefined): Visibility {
    return resolveVisibility(requested, this.definition);
  }
}

/**
 * A thread kind, with the rules its definition sets: the ref kinds of its subject and target, and
 * its visibility. Without a definition every thread passes.
 */
export class ThreadKind {
  constructor(
    readonly id: string,
    private readonly definition: ThreadKindDefinition | null
  ) {}

  assertRefs(subject: TypedRef | undefined, target: TypedRef | undefined): void {
    if (!this.definition) {
      return;
    }

    const label = `thread kind "${this.id}"`;

    assertRoleRefKind('subject', label, this.definition.subjectKinds, subject);
    assertRoleRefKind('target', label, this.definition.targetKinds, target);
  }

  /** The visibility of a new thread of this kind. */
  visibility(requested: Visibility | undefined): Visibility {
    return resolveVisibility(requested, this.definition);
  }
}
