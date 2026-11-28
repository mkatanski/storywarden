import type { Visibility } from '@storywarden/shared/domain';
import { NarrativeConsequenceRecordedEvent } from './events/narrative-consequence-recorded.event';
import { optionalRefPayload } from './events/ref-payload';
import type { NarrativeConsequenceRow } from './narrative-consequence.types';
import type { ConsequenceKind } from './narrative-kinds';
import { NarrativeState } from './narrative-state';
import type { NarrativePromotion } from './relationship-state.types';
import type { TypedRef } from './value-objects/typed-ref';

/** What a consequence stores. */
export type NarrativeConsequenceData = Omit<NarrativeConsequenceRow, 'createdAt' | 'updatedAt'>;

/** A consequence as a request records it. */
export type NarrativeConsequenceRecord = {
  subject?: TypedRef;
  target?: TypedRef;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detail: Record<string, unknown>;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
};

/** A consequence's stored detail, parsed, or `null` when the stored text is not JSON. */
export function parseDetailJson(detailJson: string): unknown {
  try {
    const detail: unknown = JSON.parse(detailJson);
    return detail;
  } catch {
    return null;
  }
}

/**
 * A durable consequence in a campaign, with a subject, a target, a scope and a detail its kind's
 * schema checks. Recording one always adds a new consequence: it never changes after that, except
 * by promotion, and it is `active` until it ends `resolved`, `superseded` or `retired`.
 */
export class NarrativeConsequence extends NarrativeState<
  'consequence',
  NarrativeConsequenceData,
  NarrativeConsequenceRecordedEvent
> {
  private constructor(data: NarrativeConsequenceData) {
    super('consequence', data);
  }

  static restore(data: NarrativeConsequenceData): NarrativeConsequence {
    return new NarrativeConsequence({ ...data });
  }

  /**
   * Records an active consequence of `kind`, after checking its refs, scope and detail against the
   * kind, with the kind's visibility or an override it allows.
   */
  static record(
    id: string,
    campaignId: string,
    kind: ConsequenceKind,
    record: NarrativeConsequenceRecord
  ): NarrativeConsequence {
    const { subject, target } = record;

    kind.assertRefs(subject, target);
    kind.assertScope(record.scope);
    kind.assertDetail(record.detail);

    const consequence = new NarrativeConsequence({
      id,
      campaignId,
      kind: kind.id,
      subjectRefKind: subject?.kind ?? null,
      subjectRefId: subject?.id ?? null,
      targetRefKind: target?.kind ?? null,
      targetRefId: target?.id ?? null,
      scope: record.scope,
      summary: record.summary,
      detailJson: JSON.stringify(record.detail),
      visibility: kind.visibility(record.visibility),
      promotion: record.promotion ?? 'none',
      status: 'active'
    });
    const { data } = consequence;

    consequence.apply(
      new NarrativeConsequenceRecordedEvent(campaignId, {
        stateId: id,
        kind: data.kind,
        subject: optionalRefPayload(data.subjectRefKind, data.subjectRefId),
        target: optionalRefPayload(data.targetRefKind, data.targetRefId),
        scope: data.scope,
        summary: data.summary,
        detail: parseDetailJson(data.detailJson),
        visibility: data.visibility,
        promotion: data.promotion,
        status: data.status
      })
    );
    return consequence;
  }
}
