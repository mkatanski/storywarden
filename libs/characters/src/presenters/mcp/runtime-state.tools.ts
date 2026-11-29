import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { visibilitySchema, type SessionContext } from '@storywarden/shared/domain';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import { RestoreResourceCommand } from '../../application/commands/restore-resource.command';
import { SetResourceValueCommand } from '../../application/commands/set-resource-value.command';
import { SpendResourceCommand } from '../../application/commands/spend-resource.command';
import { GetRuntimeStateQuery } from '../../application/queries/get-runtime-state.query';
import { characterSubject } from '../../application/runtime-subjects';

export const runtimeResourceStateSchema = z.object({
  subject: runtimeSubjectRefOutputSchema,
  resourceId: z.string().min(1),
  currentValue: z.number().int(),
  maxValue: z.number().int(),
  visibility: visibilitySchema
});

export const runtimeEffectStateSchema = z.object({
  id: z.string().min(1),
  subject: runtimeSubjectRefOutputSchema,
  effectId: z.string().min(1),
  status: z.enum(['active', 'expired', 'removed', 'superseded']),
  visibility: visibilitySchema,
  exclusiveSlotKey: z.string().min(1).optional(),
  durationJson: z.string(),
  stateJson: z.string()
});

export const runtimeStateEnvelopeSchema = z.object({
  subject: runtimeSubjectRefOutputSchema,
  resources: z.array(runtimeResourceStateSchema),
  effects: z.array(runtimeEffectStateSchema)
});

export const resourceMutationSchema = z.object({
  subject: runtimeSubjectRefOutputSchema,
  resourceId: z.string().min(1),
  changeKind: z.enum(['spent', 'restored', 'set']),
  before: z.object({
    currentValue: z.number().int(),
    maxValue: z.number().int()
  }),
  after: z.object({
    currentValue: z.number().int(),
    maxValue: z.number().int()
  }),
  reasonCode: z.string().min(1),
  visibility: visibilitySchema
});

const getCharacterRuntimeStateInput = z.object({
  characterId: nonEmptyStringInputSchema
});

const resourceAmountInput = z.object({
  characterId: nonEmptyStringInputSchema,
  resourceId: nonEmptyStringInputSchema,
  amount: z.number().int().min(1),
  reasonCode: nonEmptyStringInputSchema
});

const setResourceValueInput = z.object({
  characterId: nonEmptyStringInputSchema,
  resourceId: nonEmptyStringInputSchema,
  value: z.number().int().min(0),
  reasonCode: nonEmptyStringInputSchema
});

/**
 * The tools for the live runtime resources and effects of a character in the campaign's character
 * scope: the state is a query, and each resource change a command, which logs it.
 */
@Injectable()
export class RuntimeStateTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'get_character_runtime_state',
    description: 'Return live runtime resources and active effects for one character.',
    input: getCharacterRuntimeStateInput,
    output: runtimeStateEnvelopeSchema,
    readOnly: true
  })
  getCharacterRuntimeState(
    { characterId }: z.output<typeof getCharacterRuntimeStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof runtimeStateEnvelopeSchema>> {
    return this.queryBus.execute(new GetRuntimeStateQuery(session, characterSubject(characterId)));
  }

  @Tool({
    name: 'spend_resource',
    description: 'Spend a live runtime resource from a character.',
    input: resourceAmountInput,
    output: resourceMutationSchema
  })
  spendResource(
    { characterId, resourceId, amount, reasonCode }: z.output<typeof resourceAmountInput>,
    session: SessionContext
  ): Promise<z.output<typeof resourceMutationSchema>> {
    return this.commandBus.execute(
      new SpendResourceCommand(session, {
        subject: characterSubject(characterId),
        resourceId,
        amount,
        reasonCode
      })
    );
  }

  @Tool({
    name: 'restore_resource',
    description: 'Restore a live runtime resource for a character.',
    input: resourceAmountInput,
    output: resourceMutationSchema
  })
  restoreResource(
    { characterId, resourceId, amount, reasonCode }: z.output<typeof resourceAmountInput>,
    session: SessionContext
  ): Promise<z.output<typeof resourceMutationSchema>> {
    return this.commandBus.execute(
      new RestoreResourceCommand(session, {
        subject: characterSubject(characterId),
        resourceId,
        amount,
        reasonCode
      })
    );
  }

  @Tool({
    name: 'set_resource_value',
    description: 'Set a live runtime resource to an exact value.',
    input: setResourceValueInput,
    output: resourceMutationSchema
  })
  setResourceValue(
    { characterId, resourceId, value, reasonCode }: z.output<typeof setResourceValueInput>,
    session: SessionContext
  ): Promise<z.output<typeof resourceMutationSchema>> {
    return this.commandBus.execute(
      new SetResourceValueCommand(session, {
        subject: characterSubject(characterId),
        resourceId,
        value,
        reasonCode
      })
    );
  }
}
