import { randomUUID } from 'node:crypto';
import type { CampaignContext, Visibility } from '@storywarden/shared/domain';
import { formatJsonSchemaErrors } from '@storywarden/shared/util';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import { assertRoleRefKind, resolveVisibility } from './kind-constraints';
import type {
  ConsequenceKindDefinition,
  NarrativeKindCatalog,
  NarrativeKindCatalogs
} from './kind-definitions';
import { resolveRef } from './refs';
import type { NarrativeRef, NarrativeStateServiceDeps } from './types';

export type NarrativeConsequencesDeps = Pick<
  NarrativeStateServiceDeps,
  'resolver' | 'consequences'
> & {
  kinds: NarrativeKindCatalogs;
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

/** Checks the detail against the schema its kind names, when the module defines the kind. */
function assertDetailMatchesSchema(
  kinds: NarrativeKindCatalog,
  kind: string,
  definition: ConsequenceKindDefinition | null,
  detail: Record<string, unknown>
): void {
  if (!definition) {
    return;
  }

  const validate = kinds.detailSchemaValidator(definition.detailSchema);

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

/** Records each campaign's consequences, each checked against its kind and detail schema. */
export class NarrativeConsequences {
  constructor(private readonly deps: NarrativeConsequencesDeps) {}

  record(
    campaign: CampaignContext,
    consequence: NarrativeConsequenceInput
  ): NarrativeConsequenceRow {
    const subject = resolveRef(this.deps.resolver, campaign, consequence.subject);
    const target = resolveRef(this.deps.resolver, campaign, consequence.target);
    const kinds = this.deps.kinds.get(campaign.system);
    const definition = kinds.consequenceDefinition(consequence.kind);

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

    assertDetailMatchesSchema(kinds, consequence.kind, definition, consequence.detail);

    const id = randomUUID();
    this.deps.consequences.create({
      id,
      campaignId: campaign.campaignId,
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
}
