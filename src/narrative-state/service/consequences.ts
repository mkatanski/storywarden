import { randomUUID } from 'node:crypto';
import type { Visibility } from '../../audit/types.js';
import type { NarrativePromotion } from '../../db/repositories/relationship-state-repository.js';
import { assertRoleRefKind, resolveVisibility } from './kind-constraints.js';
import type { ConsequenceKindDefinition, DetailSchemaValidator } from './kind-definitions.js';
import { resolveRef } from './refs.js';
import type { NarrativeConsequenceStore, NarrativeRef, NarrativeRefResolver } from './types.js';

export type ConsequenceDeps = {
  campaignId: string;
  resolver: NarrativeRefResolver;
  consequences: NarrativeConsequenceStore;
  consequenceDefinition: (kind: string) => ConsequenceKindDefinition | null;
  detailSchemaValidators: ReadonlyMap<string, DetailSchemaValidator>;
};

export type NarrativeConsequenceInput = {
  kind: string;
  subject?: NarrativeRef;
  target?: NarrativeRef;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detail: Record<string, unknown>;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
};

function formatAjvErrors(errors: Array<{ instancePath?: string; message?: string }>) {
  return errors
    .map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`)
    .join('; ');
}

function assertConsequenceDetailMatchesSchema(
  deps: ConsequenceDeps,
  kind: string,
  definition: ConsequenceKindDefinition | null,
  detail: Record<string, unknown>
) {
  if (!definition) {
    return;
  }

  const validate = deps.detailSchemaValidators.get(definition.detailSchema);

  if (!validate) {
    throw new Error(
      `Missing detail schema "${definition.detailSchema}" for consequence kind "${kind}"`
    );
  }

  if (validate(detail)) {
    return;
  }

  throw new Error(
    `Narrative consequence detail validation failed for kind "${kind}": ${formatAjvErrors(
      validate.errors ?? []
    )}`
  );
}

export function recordNarrativeConsequence(
  deps: ConsequenceDeps,
  consequence: NarrativeConsequenceInput
) {
  const subject = resolveRef(deps.resolver, consequence.subject);
  const target = resolveRef(deps.resolver, consequence.target);
  const definition = deps.consequenceDefinition(consequence.kind);

  if (definition) {
    assertRoleRefKind(
      'subject',
      `consequence kind "${consequence.kind}"`,
      definition.subjectKinds,
      subject
    );
    assertRoleRefKind(
      'target',
      `consequence kind "${consequence.kind}"`,
      definition.targetKinds,
      target
    );

    if (!definition.scopes.includes(consequence.scope)) {
      throw new Error(
        `Invalid scope "${consequence.scope}" for consequence kind "${consequence.kind}"`
      );
    }
  }

  assertConsequenceDetailMatchesSchema(deps, consequence.kind, definition, consequence.detail);

  const id = randomUUID();
  deps.consequences.create({
    id,
    campaignId: deps.campaignId,
    kind: consequence.kind,
    subjectRefKind: subject?.kind ?? null,
    subjectRefId: subject?.id ?? null,
    targetRefKind: target?.kind ?? null,
    targetRefId: target?.id ?? null,
    scope: consequence.scope,
    summary: consequence.summary,
    detailJson: JSON.stringify(consequence.detail),
    visibility: resolveVisibility(consequence.visibility, definition),
    promotion: consequence.promotion ?? 'none',
    status: 'active'
  });

  const row = deps.consequences.get(id);

  if (!row) {
    throw new Error(`Narrative consequence not found: ${id}`);
  }

  return row;
}
