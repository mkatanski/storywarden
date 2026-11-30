import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';
import type { SessionContext } from '@storywarden/shared/domain';
import { AdvanceNarrativeThreadCommand } from '../../application/commands/advance-narrative-thread.command';
import { PromoteNarrativeStateCommand } from '../../application/commands/promote-narrative-state.command';
import { RecordNarrativeConsequenceCommand } from '../../application/commands/record-narrative-consequence.command';
import { RegisterNarrativeRefCommand } from '../../application/commands/register-narrative-ref.command';
import { ResolveNarrativeStateCommand } from '../../application/commands/resolve-narrative-state.command';
import { UpsertRelationshipStateCommand } from '../../application/commands/upsert-relationship-state.command';
import { ListNarrativeStateQuery } from '../../application/queries/list-narrative-state.query';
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
    rankKey: nonEmptyStringInputSchema.optional(),
    supersedes: z.object({ reasonCode: nonEmptyStringInputSchema }).strict().optional()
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

/**
 * The tools that register narrative refs and change or list the campaign's narrative state:
 * relationships, consequences and threads. Each change is a command, whose handler appends one
 * event with the state's visibility; the listing is a query. A tool narrows its result, read from
 * loosely typed rows, to its output schema.
 */
@Injectable()
export class NarrativeStateTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'register_narrative_ref',
    description: 'Register or refresh a narrative reference for the active campaign.',
    input: registerNarrativeRefInput,
    output: narrativeRefRowSchema
  })
  registerNarrativeRef(
    input: z.output<typeof registerNarrativeRefInput>,
    session: SessionContext
  ): Promise<z.output<typeof narrativeRefRowSchema>> {
    return this.commandBus.execute(new RegisterNarrativeRefCommand(session, input));
  }

  @Tool({
    name: 'upsert_relationship_state',
    description:
      'Update the active narrative relationship state with this kind and endpoints, or create one. ' +
      'When the relationship has become a new one rather than changed (trust broken and rebuilt, ' +
      'say), pass supersedes with a reasonCode: the active one ends as superseded, with the new ' +
      'one (which gets its own id) as its replacement. The new one takes the visibility and ' +
      "promotion given here, or the old one's when they are left out. supersedes needs an active " +
      'relationship with this kind and endpoints.',
    input: upsertRelationshipStateInput,
    output: relationshipStateRowSchema
  })
  async upsertRelationshipState(
    input: z.output<typeof upsertRelationshipStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof relationshipStateRowSchema>> {
    const row = await this.commandBus.execute(new UpsertRelationshipStateCommand(session, input));

    assertToolOutput('upsert_relationship_state', relationshipStateRowSchema, row);
    return row;
  }

  @Tool({
    name: 'record_narrative_consequence',
    description: 'Record a narrative consequence tied to the current campaign.',
    input: recordNarrativeConsequenceInput,
    output: narrativeConsequenceRowSchema
  })
  async recordNarrativeConsequence(
    input: z.output<typeof recordNarrativeConsequenceInput>,
    session: SessionContext
  ): Promise<z.output<typeof narrativeConsequenceRowSchema>> {
    const row = await this.commandBus.execute(
      new RecordNarrativeConsequenceCommand(session, input)
    );

    assertToolOutput('record_narrative_consequence', narrativeConsequenceRowSchema, row);
    return row;
  }

  @Tool({
    name: 'advance_narrative_thread',
    description: 'Advance or create a narrative thread.',
    input: advanceNarrativeThreadInput,
    output: narrativeThreadRowSchema
  })
  async advanceNarrativeThread(
    input: z.output<typeof advanceNarrativeThreadInput>,
    session: SessionContext
  ): Promise<z.output<typeof narrativeThreadRowSchema>> {
    const row = await this.commandBus.execute(new AdvanceNarrativeThreadCommand(session, input));

    assertToolOutput('advance_narrative_thread', narrativeThreadRowSchema, row);
    return row;
  }

  @Tool({
    name: 'promote_narrative_state',
    description: 'Promote a narrative state into a more prominent tier.',
    input: promoteNarrativeStateInput,
    output: promoteNarrativeStateOutputSchema
  })
  async promoteNarrativeState(
    input: z.output<typeof promoteNarrativeStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof promoteNarrativeStateOutputSchema>> {
    const promoted = {
      row: await this.commandBus.execute(new PromoteNarrativeStateCommand(session, input))
    };

    assertToolOutput('promote_narrative_state', promoteNarrativeStateOutputSchema, promoted);
    return promoted;
  }

  @Tool({
    name: 'resolve_narrative_state',
    description: 'Resolve a narrative state into a terminal status.',
    input: resolveNarrativeStateInput,
    output: resolveNarrativeStateOutputSchema
  })
  async resolveNarrativeState(
    input: z.output<typeof resolveNarrativeStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof resolveNarrativeStateOutputSchema>> {
    const resolution = await this.commandBus.execute(
      new ResolveNarrativeStateCommand(session, input)
    );

    assertToolOutput('resolve_narrative_state', resolveNarrativeStateOutputSchema, resolution);
    return resolution;
  }

  @Tool({
    name: 'list_narrative_state',
    description: 'List the campaign narrative state snapshot.',
    input: listNarrativeStateInput,
    output: listNarrativeStateOutputSchema,
    readOnly: true
  })
  async listNarrativeState(
    _input: z.output<typeof listNarrativeStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof listNarrativeStateOutputSchema>> {
    const snapshot = await this.queryBus.execute(new ListNarrativeStateQuery(session));

    assertToolOutput('list_narrative_state', listNarrativeStateOutputSchema, snapshot);
    return snapshot;
  }
}
