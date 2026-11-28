import * as z from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import type { EventLogRepository } from '@storywarden/audit';
import type { NarrativeStateService } from '../../application/narrative-state.service';
import type { TransactionRunner } from '@storywarden/core/database';
import {
  assertToolOutput,
  Tool,
  nonEmptyStringInputSchema,
  stringOrNumberIdInputSchema
} from '@storywarden/core/mcp';
import {
  listNarrativeStateOutputSchema,
  narrativeConsequenceRowSchema,
  narrativePromotionSchema,
  narrativeRefInputSchema,
  narrativeRefRowSchema,
  narrativeRegisterRefKindSchema,
  narrativeScopeSchema,
  narrativeStateTypeSchema,
  narrativeTerminalStatusSchema,
  narrativeThreadNextStatusSchema,
  narrativeThreadRowSchema,
  promoteNarrativeStateOutputSchema,
  relationshipStateRowSchema,
  resolveNarrativeStateOutputSchema
} from './dto/narrative.dto';

const registerNarrativeRefInput = z
  .object({
    refKind: narrativeRegisterRefKindSchema,
    refId: stringOrNumberIdInputSchema,
    displayName: nonEmptyStringInputSchema,
    metadata: z.record(z.string(), z.unknown()).optional()
  })
  .strict();

const upsertRelationshipStateInput = z
  .object({
    kind: nonEmptyStringInputSchema,
    source: narrativeRefInputSchema,
    target: narrativeRefInputSchema,
    summary: nonEmptyStringInputSchema,
    visibility: visibilitySchema.optional(),
    promotion: narrativePromotionSchema.optional(),
    strengthValue: z.number().optional(),
    rankKey: nonEmptyStringInputSchema.optional()
  })
  .strict();

const recordNarrativeConsequenceInput = z
  .object({
    kind: nonEmptyStringInputSchema,
    subject: narrativeRefInputSchema.optional(),
    target: narrativeRefInputSchema.optional(),
    scope: narrativeScopeSchema,
    summary: nonEmptyStringInputSchema,
    detail: z.record(z.string(), z.unknown()),
    visibility: visibilitySchema.optional(),
    promotion: narrativePromotionSchema.optional()
  })
  .strict();

const advanceNarrativeThreadInput = z
  .object({
    threadId: stringOrNumberIdInputSchema.optional(),
    kind: nonEmptyStringInputSchema,
    title: nonEmptyStringInputSchema,
    subject: narrativeRefInputSchema.optional(),
    target: narrativeRefInputSchema.optional(),
    summary: nonEmptyStringInputSchema,
    visibility: visibilitySchema.optional(),
    promotion: narrativePromotionSchema.optional(),
    nextStatus: narrativeThreadNextStatusSchema.optional()
  })
  .strict();

const promoteNarrativeStateInput = z
  .object({
    stateType: narrativeStateTypeSchema,
    stateId: stringOrNumberIdInputSchema,
    promotion: narrativePromotionSchema
  })
  .strict();

const resolveNarrativeStateInput = z
  .object({
    stateType: narrativeStateTypeSchema,
    stateId: stringOrNumberIdInputSchema,
    terminalStatus: narrativeTerminalStatusSchema,
    reasonCode: nonEmptyStringInputSchema,
    replacementStateId: stringOrNumberIdInputSchema.optional()
  })
  .strict();

const listNarrativeStateInput = z.object({}).strict();

function parseDetailJson(detailJson: string): unknown {
  try {
    const detail: unknown = JSON.parse(detailJson);
    return detail;
  } catch {
    return null;
  }
}

/**
 * What the narrative state tools use: the session of each call, the narrative state service, and
 * the event log, which mirrors each change in the same transaction with the turn metadata current
 * at that moment.
 */
export type NarrativeStateToolsDeps = {
  /** The session the tools serve, with the turn in progress at the moment of the call. */
  session: () => SessionContext;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
  narrativeStateService: Pick<
    NarrativeStateService,
    | 'registerNarrativeRef'
    | 'upsertRelationshipState'
    | 'recordNarrativeConsequence'
    | 'advanceNarrativeThread'
    | 'promoteNarrativeState'
    | 'resolveNarrativeState'
    | 'listNarrativeState'
  >;
};

/**
 * The tools that register narrative refs and change or list the campaign's narrative state:
 * relationships, consequences and threads. Each change appends one event with the state's
 * visibility.
 */
export class NarrativeStateTools {
  constructor(private readonly deps: NarrativeStateToolsDeps) {}

  @Tool({
    name: 'register_narrative_ref',
    description: 'Register or refresh a narrative reference for the active campaign.',
    input: registerNarrativeRefInput,
    output: narrativeRefRowSchema
  })
  registerNarrativeRef({
    refKind,
    refId,
    displayName,
    metadata
  }: z.output<typeof registerNarrativeRefInput>): Promise<z.output<typeof narrativeRefRowSchema>> {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const session = this.deps.session();
        const result = this.deps.narrativeStateService.registerNarrativeRef(session, {
          refKind,
          refId,
          displayName,
          ...(metadata ? { metadata } : {})
        });

        this.deps.eventLog.append(
          session.sessionId,
          'narrative_ref_registered',
          {
            refKind: result.refKind,
            refId: result.refId,
            displayName: result.displayName,
            status: result.status,
            metadata: metadata ?? {}
          },
          'owner_audit',
          session.turn
        );

        return result;
      })
    );
  }

  @Tool({
    name: 'upsert_relationship_state',
    description: 'Create or update a narrative relationship state.',
    input: upsertRelationshipStateInput,
    output: relationshipStateRowSchema
  })
  upsertRelationshipState(
    input: z.output<typeof upsertRelationshipStateInput>
  ): Promise<z.output<typeof relationshipStateRowSchema>> {
    return promiseTry(() => {
      const committed = this.deps.transaction.run(() => {
        const session = this.deps.session();
        const result = this.deps.narrativeStateService.upsertRelationshipState(session, input);

        this.appendNarrativeEvent(
          session,
          'relationship_state_changed',
          {
            stateId: result.id,
            kind: result.kind,
            source: { kind: result.sourceRefKind, id: result.sourceRefId },
            target: { kind: result.targetRefKind, id: result.targetRefId },
            summary: result.summary,
            visibility: result.visibility,
            promotion: result.promotion,
            status: result.status,
            strengthValue: result.strengthValue,
            rankKey: result.rankKey
          },
          result
        );

        return result;
      });

      assertToolOutput('upsert_relationship_state', relationshipStateRowSchema, committed);

      return committed;
    });
  }

  @Tool({
    name: 'record_narrative_consequence',
    description: 'Record a narrative consequence tied to the current campaign.',
    input: recordNarrativeConsequenceInput,
    output: narrativeConsequenceRowSchema
  })
  recordNarrativeConsequence(
    input: z.output<typeof recordNarrativeConsequenceInput>
  ): Promise<z.output<typeof narrativeConsequenceRowSchema>> {
    return promiseTry(() => {
      const committed = this.deps.transaction.run(() => {
        const session = this.deps.session();
        const result = this.deps.narrativeStateService.recordNarrativeConsequence(session, input);

        this.appendNarrativeEvent(
          session,
          'narrative_consequence_recorded',
          {
            stateId: result.id,
            kind: result.kind,
            subject: result.subjectRefKind
              ? { kind: result.subjectRefKind, id: result.subjectRefId }
              : undefined,
            target: result.targetRefKind
              ? { kind: result.targetRefKind, id: result.targetRefId }
              : undefined,
            scope: result.scope,
            summary: result.summary,
            detail: parseDetailJson(result.detailJson),
            visibility: result.visibility,
            promotion: result.promotion,
            status: result.status
          },
          result
        );

        return result;
      });

      assertToolOutput('record_narrative_consequence', narrativeConsequenceRowSchema, committed);

      return committed;
    });
  }

  @Tool({
    name: 'advance_narrative_thread',
    description: 'Advance or create a narrative thread.',
    input: advanceNarrativeThreadInput,
    output: narrativeThreadRowSchema
  })
  advanceNarrativeThread(
    input: z.output<typeof advanceNarrativeThreadInput>
  ): Promise<z.output<typeof narrativeThreadRowSchema>> {
    return promiseTry(() => {
      const committed = this.deps.transaction.run(() => {
        const session = this.deps.session();
        const result = this.deps.narrativeStateService.advanceNarrativeThread(session, input);

        this.appendNarrativeEvent(
          session,
          'narrative_thread_changed',
          {
            stateId: result.id,
            kind: result.kind,
            title: result.title,
            subject: result.subjectRefKind
              ? { kind: result.subjectRefKind, id: result.subjectRefId }
              : undefined,
            target: result.targetRefKind
              ? { kind: result.targetRefKind, id: result.targetRefId }
              : undefined,
            summary: result.summary,
            visibility: result.visibility,
            promotion: result.promotion,
            status: result.status
          },
          result
        );

        return result;
      });

      assertToolOutput('advance_narrative_thread', narrativeThreadRowSchema, committed);

      return committed;
    });
  }

  @Tool({
    name: 'promote_narrative_state',
    description: 'Promote a narrative state into a more prominent tier.',
    input: promoteNarrativeStateInput,
    output: promoteNarrativeStateOutputSchema
  })
  promoteNarrativeState(
    input: z.output<typeof promoteNarrativeStateInput>
  ): Promise<z.output<typeof promoteNarrativeStateOutputSchema>> {
    return promiseTry(() => {
      const committed = this.deps.transaction.run(() => {
        const session = this.deps.session();
        const row = this.deps.narrativeStateService.promoteNarrativeState(session, input);

        this.appendNarrativeEvent(
          session,
          'narrative_state_promoted',
          {
            stateType: input.stateType,
            stateId: input.stateId,
            promotion: input.promotion,
            visibility: row.visibility,
            status: row.status
          },
          row
        );

        return { row };
      });

      assertToolOutput('promote_narrative_state', promoteNarrativeStateOutputSchema, committed);

      return committed;
    });
  }

  @Tool({
    name: 'resolve_narrative_state',
    description: 'Resolve a narrative state into a terminal status.',
    input: resolveNarrativeStateInput,
    output: resolveNarrativeStateOutputSchema
  })
  resolveNarrativeState(
    input: z.output<typeof resolveNarrativeStateInput>
  ): Promise<z.output<typeof resolveNarrativeStateOutputSchema>> {
    return promiseTry(() => {
      const committed = this.deps.transaction.run(() => {
        const session = this.deps.session();
        const result = this.deps.narrativeStateService.resolveNarrativeState(session, input);

        this.appendNarrativeEvent(
          session,
          'narrative_state_resolved',
          {
            stateType: result.stateType,
            stateId: result.stateId,
            fromStatus: result.fromStatus,
            toStatus: result.toStatus,
            reasonCode: result.reasonCode,
            replacementStateId: result.replacementStateId,
            visibility: result.row.visibility
          },
          result.row
        );

        return result;
      });

      assertToolOutput('resolve_narrative_state', resolveNarrativeStateOutputSchema, committed);

      return committed;
    });
  }

  @Tool({
    name: 'list_narrative_state',
    description: 'List the campaign narrative state snapshot.',
    input: listNarrativeStateInput,
    output: listNarrativeStateOutputSchema
  })
  listNarrativeState(): Promise<z.output<typeof listNarrativeStateOutputSchema>> {
    return promiseTry(() => {
      const snapshot = this.deps.narrativeStateService.listNarrativeState(this.deps.session());

      assertToolOutput('list_narrative_state', listNarrativeStateOutputSchema, snapshot);

      return snapshot;
    });
  }

  private appendNarrativeEvent(
    session: SessionContext,
    kind: string,
    payload: unknown,
    state: { visibility: z.output<typeof visibilitySchema> }
  ) {
    this.deps.eventLog.append(session.sessionId, kind, payload, state.visibility, session.turn);
  }
}
