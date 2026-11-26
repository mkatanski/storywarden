import type { OwnerAuditEntry } from '../../audit/types.js';
import type { PendingNarrativeInfluenceRow } from '../../db/repositories/pending-narrative-influence-repository.js';
import type { ToolContext, ToolEventMetadata } from '../context.js';

export type NarrativeInfluenceContext = Pick<
  ToolContext,
  'transaction' | 'eventLog' | 'sessionId' | 'explanations' | 'pendingNarrativeInfluences'
>;

/** Appends `narrative_influence_recorded` and stores the owner-audit explanation for it. */
export function persistNarrativeInfluence(
  ctx: Pick<NarrativeInfluenceContext, 'eventLog' | 'sessionId' | 'explanations'>,
  record: PendingNarrativeInfluenceRow,
  outcomeEventId: number,
  metadata: ToolEventMetadata
): OwnerAuditEntry {
  const eventId = ctx.eventLog.append(
    ctx.sessionId,
    'narrative_influence_recorded',
    {
      explanationRef: record.explanationRef,
      decisionKind: 'narrative_influence',
      stateIds: record.stateIds,
      outcomeEventId,
      summary: record.summary
    },
    record.visibility,
    metadata
  );

  return ctx.explanations.create({
    explanationRef: record.explanationRef,
    eventId,
    turnId: record.turnId,
    policyVersionId: record.policyVersionId,
    stateIds: record.stateIds,
    visibility: 'owner_audit',
    decisionKind: 'narrative_influence',
    summary: record.summary,
    outcomeEventId
  });
}

export function finalizePendingNarrativeInfluences(
  ctx: NarrativeInfluenceContext,
  context: { turnId: string; policyVersionId: number; outcomeEventId: number }
): OwnerAuditEntry[] {
  return ctx.transaction(() => {
    const finalized: OwnerAuditEntry[] = [];

    for (const record of ctx.pendingNarrativeInfluences.listByTurn(context.turnId)) {
      if (record.policyVersionId !== context.policyVersionId) {
        throw new Error(
          `Cannot finalize pending narrative influence for turn ${context.turnId} from policy version ${String(record.policyVersionId)}`
        );
      }

      finalized.push(
        persistNarrativeInfluence(ctx, record, context.outcomeEventId, {
          turnId: context.turnId,
          policyVersionId: context.policyVersionId
        })
      );
    }

    ctx.pendingNarrativeInfluences.deleteByTurn(context.turnId);

    return finalized;
  });
}

export function drainPendingNarrativeInfluencesForSession(
  ctx: NarrativeInfluenceContext,
  sessionId: string
): OwnerAuditEntry[] {
  return ctx.transaction(() => {
    const finalized: OwnerAuditEntry[] = [];
    const drainedTurnIds = new Set<string>();

    for (const record of ctx.pendingNarrativeInfluences.listFinalizableBySession(sessionId)) {
      finalized.push(
        persistNarrativeInfluence(ctx, record, record.outcomeEventId, {
          turnId: record.turnId,
          policyVersionId: record.policyVersionId
        })
      );
      drainedTurnIds.add(record.turnId);
    }

    for (const turnId of drainedTurnIds) {
      ctx.pendingNarrativeInfluences.deleteByTurn(turnId);
    }

    return finalized;
  });
}

export function discardPendingNarrativeInfluences(
  ctx: NarrativeInfluenceContext,
  turnId: string
): void {
  ctx.pendingNarrativeInfluences.deleteByTurn(turnId);
}
