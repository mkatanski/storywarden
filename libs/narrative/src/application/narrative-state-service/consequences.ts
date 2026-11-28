import { randomUUID } from 'node:crypto';
import type { Visibility } from '@storywarden/shared/domain';
import { formatJsonSchemaErrors } from '@storywarden/shared/util';
import type { NarrativeConsequenceRow } from '../../infrastructure/persistence/sqlite-narrative-consequence.repository';
import type { NarrativePromotion } from '../../infrastructure/persistence/sqlite-relationship-state.repository';
import { assertRoleRefKind, resolveVisibility } from './kind-constraints';
import type { ConsequenceKindDefinition, NarrativeKindCatalog } from './kind-definitions';
import { resolveRef } from './refs';
import type { NarrativeRef, NarrativeStateServiceDeps } from './types';

export type NarrativeConsequencesDeps = Pick<
  NarrativeStateServiceDeps,
  'campaignId' | 'resolver' | 'consequences'
> & {
  kinds: NarrativeKindCatalog;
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

/** Records the campaign's consequences, each checked against its kind and detail schema. */
export class NarrativeConsequences {
  constructor(private readonly deps: NarrativeConsequencesDeps) {}

  record(consequence: NarrativeConsequenceInput): NarrativeConsequenceRow {
    const subject = resolveRef(this.deps.resolver, consequence.subject);
    const target = resolveRef(this.deps.resolver, consequence.target);
    const definition = this.deps.kinds.consequenceDefinition(consequence.kind);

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

    this.assertDetailMatchesSchema(consequence.kind, definition, consequence.detail);

    const id = randomUUID();
    this.deps.consequences.create({
      id,
      campaignId: this.deps.campaignId,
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

    const row = this.deps.consequences.get(id);

    if (!row) {
      throw new Error(`Narrative consequence not found: ${id}`);
    }

    return row;
  }

  private assertDetailMatchesSchema(
    kind: string,
    definition: ConsequenceKindDefinition | null,
    detail: Record<string, unknown>
  ): void {
    if (!definition) {
      return;
    }

    const validate = this.deps.kinds.detailSchemaValidator(definition.detailSchema);

    if (!validate) {
      throw new Error(
        `Missing detail schema "${definition.detailSchema}" for consequence kind "${kind}"`
      );
    }

    if (validate(detail)) {
      return;
    }

    throw new Error(
      `Narrative consequence detail validation failed for kind "${kind}": ${formatJsonSchemaErrors(
        validate.errors
      )}`
    );
  }
}
