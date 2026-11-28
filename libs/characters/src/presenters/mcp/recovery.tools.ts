import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema,
  Tool
} from '@storywarden/core/mcp';
import { ApplyRecoveryCommand } from '../../application/commands/apply-recovery.command';
import { characterSubject } from '../../application/runtime-subjects';
import { removeEffectResultSchema } from './effect.tools';
import { resourceMutationSchema } from './runtime-state.tools';

const recoveryContextInputSchema = z.object({
  elapsed: z.object({
    unit: nonEmptyStringInputSchema,
    amount: z.number().int().positive()
  }),
  interrupted: z.boolean()
});

const applyRecoveryInput = z.object({
  characterId: nonEmptyStringInputSchema,
  recoveryId: stringOrIntIdInputSchema,
  context: recoveryContextInputSchema,
  reasonCode: nonEmptyStringInputSchema
});

const applyRecoveryOutput = z.object({
  subject: runtimeSubjectRefOutputSchema,
  recoveryId: z.string().min(1),
  reasonCode: z.string().min(1),
  resourceChanges: z.array(resourceMutationSchema),
  effectChanges: z.array(removeEffectResultSchema)
});

/**
 * The tool that applies a module-defined recovery to the resources and effects of a character in
 * the campaign's character scope, as a command, which logs each change.
 */
@Injectable()
export class RecoveryTools {
  constructor(private readonly commandBus: CommandBus) {}

  @Tool({
    name: 'apply_recovery',
    description: 'Apply a module-defined recovery to runtime resources and effects.',
    input: applyRecoveryInput,
    output: applyRecoveryOutput
  })
  applyRecovery(
    { characterId, recoveryId, context, reasonCode }: z.output<typeof applyRecoveryInput>,
    session: SessionContext
  ): Promise<z.output<typeof applyRecoveryOutput>> {
    return this.commandBus.execute(
      new ApplyRecoveryCommand(session, {
        subject: characterSubject(characterId),
        recoveryId,
        context,
        reasonCode
      })
    );
  }
}
