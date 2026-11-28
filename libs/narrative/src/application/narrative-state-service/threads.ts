import { randomUUID } from 'node:crypto';
import type { CampaignContext, Visibility } from '@storywarden/shared/domain';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import { assertRoleRefKind, resolveVisibility } from './kind-constraints';
import type { NarrativeKindCatalogs } from './kind-definitions';
import { resolveRef } from './refs';
import type { NarrativeStateRecords } from './state-records';
import type { NarrativeRef, NarrativeStateServiceDeps } from './types';

/** Thread updates look the existing thread up through the shared state-record lookup. */
export type NarrativeThreadsDeps = Pick<NarrativeStateServiceDeps, 'resolver' | 'threads'> & {
  kinds: NarrativeKindCatalogs;
  records: NarrativeStateRecords;
};

export type NarrativeThreadInput = {
  threadId?: string;
  kind: string;
  title: string;
  subject?: NarrativeRef;
  target?: NarrativeRef;
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  nextStatus?: 'open' | 'advanced';
};

function assertThreadIdentityMatches(
  existing: NarrativeThreadRow,
  inputThread: {
    kind: string;
    subject?: NarrativeRef;
    target?: NarrativeRef;
    visibility?: Visibility;
    promotion?: NarrativePromotion;
  }
) {
  if (inputThread.kind !== existing.kind) {
    throw new Error(`Cannot change thread kind for ${existing.id}`);
  }

  if (
    inputThread.subject &&
    (inputThread.subject.kind !== existing.subjectRefKind ||
      inputThread.subject.id !== existing.subjectRefId)
  ) {
    throw new Error(`Cannot change thread subject for ${existing.id}`);
  }

  if (
    inputThread.target &&
    (inputThread.target.kind !== existing.targetRefKind ||
      inputThread.target.id !== existing.targetRefId)
  ) {
    throw new Error(`Cannot change thread target for ${existing.id}`);
  }

  if (inputThread.visibility !== undefined && inputThread.visibility !== existing.visibility) {
    throw new Error(`Cannot change thread visibility for ${existing.id}`);
  }

  if (inputThread.promotion !== undefined && inputThread.promotion !== existing.promotion) {
    throw new Error(`Cannot change thread promotion for ${existing.id}`);
  }
}

/** Opens and advances each campaign's threads. */
export class NarrativeThreads {
  constructor(private readonly deps: NarrativeThreadsDeps) {}

  /** Updates the thread `threadId` names, keeping its identity, or creates a new thread. */
  advance(campaign: CampaignContext, thread: NarrativeThreadInput): NarrativeThreadRow {
    const subject = resolveRef(this.deps.resolver, campaign, thread.subject);
    const target = resolveRef(this.deps.resolver, campaign, thread.target);

    if (thread.threadId) {
      const existing = this.deps.records.get(
        campaign,
        'thread',
        thread.threadId
      ) as NarrativeThreadRow;
      assertThreadIdentityMatches(existing, {
        kind: thread.kind,
        subject,
        target,
        visibility: thread.visibility,
        promotion: thread.promotion
      });

      this.deps.threads.update({
        id: thread.threadId,
        title: thread.title,
        summary: thread.summary,
        status: thread.nextStatus ?? existing.status
      });

      const updated = this.deps.threads.get(thread.threadId);

      if (!updated) {
        throw new Error(`Narrative thread not found: ${thread.threadId}`);
      }

      return updated;
    }

    const definition = this.deps.kinds.get(campaign.system).threadDefinition(thread.kind);

    if (definition) {
      assertRoleRefKind(
        'subject',
        `thread kind "${thread.kind}"`,
        definition.subjectKinds,
        subject
      );
      assertRoleRefKind('target', `thread kind "${thread.kind}"`, definition.targetKinds, target);
    }

    const id = randomUUID();
    this.deps.threads.create({
      id,
      campaignId: campaign.campaignId,
      kind: thread.kind,
      title: thread.title,
      subjectRefKind: subject?.kind ?? null,
      subjectRefId: subject?.id ?? null,
      targetRefKind: target?.kind ?? null,
      targetRefId: target?.id ?? null,
      summary: thread.summary,
      visibility: resolveVisibility(thread.visibility, definition),
      promotion: thread.promotion ?? 'none',
      status: thread.nextStatus ?? 'open'
    });

    const row = this.deps.threads.get(id);

    if (!row) {
      throw new Error(`Narrative thread not found: ${id}`);
    }

    return row;
  }
}
