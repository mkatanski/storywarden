import { randomUUID } from 'node:crypto';
import type { OwnerAuditEntry, Visibility } from '../audit/types.js';
import { aggregateRuntimeEventVisibility } from './runtime-tool-adapter.js';
import type { NarrativeConsequenceRow } from '../db/repositories/narrative-consequence-repository.js';
import type {
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRow
} from '../db/repositories/pending-narrative-influence-repository.js';
import type { NarrativeThreadRow } from '../db/repositories/narrative-thread-repository.js';
import type { RelationshipStateRow } from '../db/repositories/relationship-state-repository.js';
import type {
  AdvanceNarrativeThreadToolInput,
  ListNarrativeStateToolInput,
  PromoteNarrativeStateToolInput,
  RecordNarrativeConsequenceToolInput,
  RecordNarrativeInfluenceToolInput,
  RegisterNarrativeRefToolInput,
  ResolveNarrativeStateToolInput,
  UpsertRelationshipStateToolInput
} from './tool-registry.js';
import { promiseTry } from '../core/promise-try.js';

type EventLogLike = {
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: { turnId?: string; policyVersionId?: number }
  ): number;
};

type ExplanationRepositoryLike = {
  create(input: {
    explanationRef: string;
    eventId: number;
    turnId: string;
    policyVersionId: number;
    stateIds: string[];
    visibility: Visibility;
    decisionKind: string;
    summary: string;
    outcomeEventId?: number | null;
  }): OwnerAuditEntry;
};

type PendingNarrativeInfluenceRepositoryLike = {
  enqueue(input: {
    explanationRef: string;
    turnId: string;
    policyVersionId: number;
    stateIds: string[];
    visibility: Visibility;
    summary: string;
  }): PendingNarrativeInfluenceRow;
  listByTurn(turnId: string): PendingNarrativeInfluenceRow[];
  listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[];
  deleteByTurn(turnId: string): unknown;
};

type NarrativeStateSnapshot = {
  relationships: RelationshipStateRow[];
  consequences: NarrativeConsequenceRow[];
  threads: NarrativeThreadRow[];
};

type NarrativeStateServiceLike = {
  registerNarrativeRef(input: {
    refKind: 'npc' | 'location';
    refId: string;
    displayName: string;
    metadata?: Record<string, unknown>;
  }): {
    refKind: 'npc' | 'location';
    refId: string;
    displayName: string;
    status: 'active' | 'retired';
    metadataJson: string;
  };
  upsertRelationshipState(input: UpsertRelationshipStateToolInput): RelationshipStateRow;
  recordNarrativeConsequence(input: RecordNarrativeConsequenceToolInput): NarrativeConsequenceRow;
  advanceNarrativeThread(input: AdvanceNarrativeThreadToolInput): NarrativeThreadRow;
  promoteNarrativeState(
    input: PromoteNarrativeStateToolInput
  ): RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;
  resolveNarrativeState(input: ResolveNarrativeStateToolInput): {
    stateType: ResolveNarrativeStateToolInput['stateType'];
    stateId: string;
    fromStatus: string;
    toStatus: string;
    reasonCode: string;
    row: RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;
    replacementStateId?: string;
  };
  listNarrativeState(): NarrativeStateSnapshot;
};

type RuntimeToolAdapterTransactionRunner = <T>(work: () => T) => T;

type NarrativeToolAdapterInput = {
  campaignId: string;
  eventLog: EventLogLike;
  explanations: ExplanationRepositoryLike;
  pendingNarrativeInfluences: PendingNarrativeInfluenceRepositoryLike;
  narrativeStateService: NarrativeStateServiceLike;
  sessionId: string;
  transaction: RuntimeToolAdapterTransactionRunner;
  getEventMetadata?: () => { turnId: string; policyVersionId: number } | undefined;
};

function stateVisibility(state: { visibility: Visibility }) {
  return state.visibility;
}

function findNarrativeStateById(snapshot: NarrativeStateSnapshot, stateId: string) {
  return (
    snapshot.relationships.find((row) => row.id === stateId) ??
    snapshot.consequences.find((row) => row.id === stateId) ??
    snapshot.threads.find((row) => row.id === stateId) ??
    null
  );
}

function appendNarrativeEvent(input: {
  eventLog: EventLogLike;
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility;
  metadata?: { turnId?: string; policyVersionId?: number };
}) {
  return input.eventLog.append(
    input.sessionId,
    input.kind,
    input.payload,
    input.visibility,
    input.metadata
  );
}

function persistNarrativeInfluence(
  input: NarrativeToolAdapterInput,
  record: PendingNarrativeInfluenceRow,
  outcomeEventId: number,
  metadata: { turnId: string; policyVersionId: number }
) {
  const eventId = appendNarrativeEvent({
    eventLog: input.eventLog,
    sessionId: input.sessionId,
    kind: 'narrative_influence_recorded',
    payload: {
      explanationRef: record.explanationRef,
      decisionKind: 'narrative_influence',
      stateIds: record.stateIds,
      outcomeEventId,
      summary: record.summary
    },
    visibility: record.visibility,
    metadata
  });

  return input.explanations.create({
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

export function createNarrativeToolAdapter(input: NarrativeToolAdapterInput) {
  const withTransaction = <T>(work: () => T) => input.transaction(work);

  return {
    finalizePendingNarrativeInfluences(context: {
      turnId: string;
      policyVersionId: number;
      outcomeEventId: number;
    }) {
      return withTransaction(() => {
        const finalized: OwnerAuditEntry[] = [];
        const records = input.pendingNarrativeInfluences.listByTurn(context.turnId);

        for (const record of records) {
          if (record.policyVersionId !== context.policyVersionId) {
            throw new Error(
              `Cannot finalize pending narrative influence for turn ${context.turnId} from policy version ${record.policyVersionId}`
            );
          }

          finalized.push(
            persistNarrativeInfluence(input, record, context.outcomeEventId, {
              turnId: context.turnId,
              policyVersionId: context.policyVersionId
            })
          );
        }

        input.pendingNarrativeInfluences.deleteByTurn(context.turnId);

        return finalized;
      });
    },
    drainPendingNarrativeInfluencesForSession(sessionId: string) {
      return withTransaction(() => {
        const finalized: OwnerAuditEntry[] = [];
        const records = input.pendingNarrativeInfluences.listFinalizableBySession(sessionId);
        const drainedTurnIds = new Set<string>();

        for (const record of records) {
          finalized.push(
            persistNarrativeInfluence(input, record, record.outcomeEventId, {
              turnId: record.turnId,
              policyVersionId: record.policyVersionId
            })
          );
          drainedTurnIds.add(record.turnId);
        }

        for (const turnId of drainedTurnIds) {
          input.pendingNarrativeInfluences.deleteByTurn(turnId);
        }

        return finalized;
      });
    },
    discardPendingNarrativeInfluences(turnId: string) {
      input.pendingNarrativeInfluences.deleteByTurn(turnId);
    },
    handlers: {
      registerNarrativeRef(toolInput: RegisterNarrativeRefToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const result = input.narrativeStateService.registerNarrativeRef({
              refKind: toolInput.refKind as 'npc' | 'location',
              refId: toolInput.refId,
              displayName: toolInput.displayName,
              ...(toolInput.metadata ? { metadata: toolInput.metadata } : {})
            });

            appendNarrativeEvent({
              eventLog: input.eventLog,
              sessionId: input.sessionId,
              kind: 'narrative_ref_registered',
              payload: {
                refKind: result.refKind,
                refId: result.refId,
                displayName: result.displayName,
                status: result.status,
                metadata: toolInput.metadata ?? {}
              },
              visibility: 'owner_audit',
              metadata: input.getEventMetadata?.()
            });

            return result;
          });
        });
      },
      upsertRelationshipState(toolInput: UpsertRelationshipStateToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const result = input.narrativeStateService.upsertRelationshipState(toolInput);
            const metadata = input.getEventMetadata?.();

            appendNarrativeEvent({
              eventLog: input.eventLog,
              sessionId: input.sessionId,
              kind: 'relationship_state_changed',
              payload: {
                stateId: result.id,
                kind: result.kind,
                source: {
                  kind: result.sourceRefKind,
                  id: result.sourceRefId
                },
                target: {
                  kind: result.targetRefKind,
                  id: result.targetRefId
                },
                summary: result.summary,
                visibility: result.visibility,
                promotion: result.promotion,
                status: result.status,
                strengthValue: result.strengthValue,
                rankKey: result.rankKey
              },
              visibility: stateVisibility(result),
              metadata
            });

            return result;
          });
        });
      },
      recordNarrativeConsequence(toolInput: RecordNarrativeConsequenceToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const result = input.narrativeStateService.recordNarrativeConsequence(toolInput);
            const metadata = input.getEventMetadata?.();

            appendNarrativeEvent({
              eventLog: input.eventLog,
              sessionId: input.sessionId,
              kind: 'narrative_consequence_recorded',
              payload: {
                stateId: result.id,
                kind: result.kind,
                subject: result.subjectRefKind
                  ? {
                      kind: result.subjectRefKind,
                      id: result.subjectRefId
                    }
                  : undefined,
                target: result.targetRefKind
                  ? {
                      kind: result.targetRefKind,
                      id: result.targetRefId
                    }
                  : undefined,
                scope: result.scope,
                summary: result.summary,
                detail: (() => {
                  try {
                    return JSON.parse(result.detailJson) as unknown;
                  } catch {
                    return null;
                  }
                })(),
                visibility: result.visibility,
                promotion: result.promotion,
                status: result.status
              },
              visibility: stateVisibility(result),
              metadata
            });

            return result;
          });
        });
      },
      advanceNarrativeThread(toolInput: AdvanceNarrativeThreadToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const result = input.narrativeStateService.advanceNarrativeThread(toolInput);
            const metadata = input.getEventMetadata?.();

            appendNarrativeEvent({
              eventLog: input.eventLog,
              sessionId: input.sessionId,
              kind: 'narrative_thread_changed',
              payload: {
                stateId: result.id,
                kind: result.kind,
                title: result.title,
                subject: result.subjectRefKind
                  ? {
                      kind: result.subjectRefKind,
                      id: result.subjectRefId
                    }
                  : undefined,
                target: result.targetRefKind
                  ? {
                      kind: result.targetRefKind,
                      id: result.targetRefId
                    }
                  : undefined,
                summary: result.summary,
                visibility: result.visibility,
                promotion: result.promotion,
                status: result.status
              },
              visibility: stateVisibility(result),
              metadata
            });

            return result;
          });
        });
      },
      promoteNarrativeState(toolInput: PromoteNarrativeStateToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const result = input.narrativeStateService.promoteNarrativeState(toolInput);
            const metadata = input.getEventMetadata?.();

            appendNarrativeEvent({
              eventLog: input.eventLog,
              sessionId: input.sessionId,
              kind: 'narrative_state_promoted',
              payload: {
                stateType: toolInput.stateType,
                stateId: toolInput.stateId,
                promotion: toolInput.promotion,
                visibility: result.visibility,
                status: result.status
              },
              visibility: stateVisibility(result),
              metadata
            });

            return result;
          });
        });
      },
      resolveNarrativeState(toolInput: ResolveNarrativeStateToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const result = input.narrativeStateService.resolveNarrativeState(toolInput);
            const metadata = input.getEventMetadata?.();

            appendNarrativeEvent({
              eventLog: input.eventLog,
              sessionId: input.sessionId,
              kind: 'narrative_state_resolved',
              payload: {
                stateType: result.stateType,
                stateId: result.stateId,
                fromStatus: result.fromStatus,
                toStatus: result.toStatus,
                reasonCode: result.reasonCode,
                replacementStateId: result.replacementStateId,
                visibility: result.row.visibility
              },
              visibility: stateVisibility(result.row),
              metadata
            });

            return result;
          });
        });
      },
      listNarrativeState(_input: ListNarrativeStateToolInput) {
        return promiseTry(() => {
          return input.narrativeStateService.listNarrativeState();
        });
      },
      recordNarrativeInfluence(toolInput: RecordNarrativeInfluenceToolInput) {
        return promiseTry(() => {
          return withTransaction(() => {
            const metadata = input.getEventMetadata?.();

            if (!metadata) {
              throw new Error('record_narrative_influence requires turn metadata');
            }

            const snapshot = input.narrativeStateService.listNarrativeState();
            const states = toolInput.stateIds.map((stateId) => {
              const row = findNarrativeStateById(snapshot, stateId);

              if (!row) {
                throw new Error(`Narrative state not found: ${stateId}`);
              }

              return row;
            });
            const visibility = aggregateRuntimeEventVisibility(
              states.map((state) => state.visibility)
            );
            const explanationRef = randomUUID();

            if (toolInput.outcomeEventId === undefined || toolInput.outcomeEventId === null) {
              const pendingRecord = input.pendingNarrativeInfluences.enqueue({
                explanationRef,
                turnId: metadata.turnId,
                policyVersionId: metadata.policyVersionId,
                stateIds: toolInput.stateIds,
                visibility,
                summary: toolInput.summary
              });

              return {
                ...pendingRecord,
                eventId: null,
                outcomeEventId: null
              };
            }

            return persistNarrativeInfluence(
              input,
              {
                explanationRef,
                turnId: metadata.turnId,
                policyVersionId: metadata.policyVersionId,
                stateIds: toolInput.stateIds,
                visibility,
                decisionKind: 'narrative_influence',
                summary: toolInput.summary,
                createdAt: new Date().toISOString()
              },
              toolInput.outcomeEventId,
              metadata
            );
          });
        });
      }
    }
  };
}
