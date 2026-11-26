import { randomUUID } from 'node:crypto';
import type { Visibility } from '../../audit/types.js';
import type { NarrativeThreadRow } from '../../db/repositories/narrative-thread-repository.js';
import type { NarrativePromotion } from '../../db/repositories/relationship-state-repository.js';
import { assertRoleRefKind, resolveVisibility } from './kind-constraints.js';
import type { ThreadKindDefinition } from './kind-definitions.js';
import { resolveRef } from './refs.js';
import { getStateRecord, type StateRecordDeps } from './state-records.js';
import type { NarrativeRef, NarrativeRefResolver } from './types.js';

/** Thread updates look the existing thread up through the shared state-record lookup. */
export type ThreadDeps = StateRecordDeps & {
  resolver: NarrativeRefResolver;
  threadDefinition: (kind: string) => ThreadKindDefinition | null;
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

/** Updates the thread `threadId` names, keeping its identity, or creates a new thread. */
export function advanceNarrativeThread(deps: ThreadDeps, thread: NarrativeThreadInput) {
  const subject = resolveRef(deps.resolver, thread.subject);
  const target = resolveRef(deps.resolver, thread.target);

  if (thread.threadId) {
    const existing = getStateRecord(deps, 'thread', thread.threadId) as NarrativeThreadRow;
    assertThreadIdentityMatches(existing, {
      kind: thread.kind,
      subject,
      target,
      visibility: thread.visibility,
      promotion: thread.promotion
    });

    deps.threads.update({
      id: thread.threadId,
      title: thread.title,
      summary: thread.summary,
      status: thread.nextStatus ?? existing.status
    });

    const updated = deps.threads.get(thread.threadId);

    if (!updated) {
      throw new Error(`Narrative thread not found: ${thread.threadId}`);
    }

    return updated;
  }

  const definition = deps.threadDefinition(thread.kind);

  if (definition) {
    assertRoleRefKind('subject', `thread kind "${thread.kind}"`, definition.subjectKinds, subject);
    assertRoleRefKind('target', `thread kind "${thread.kind}"`, definition.targetKinds, target);
  }

  const id = randomUUID();
  deps.threads.create({
    id,
    campaignId: deps.campaignId,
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

  const row = deps.threads.get(id);

  if (!row) {
    throw new Error(`Narrative thread not found: ${id}`);
  }

  return row;
}
