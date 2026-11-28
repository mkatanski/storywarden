import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { RecordNarrativeInfluenceCommand } from '../../application/commands/record-narrative-influence.command';
import {
  Tool,
  nonEmptyStringInputSchema,
  stringOrNumberIdInputSchema
} from '@storywarden/core/mcp';
import { narrativeInfluenceExplanationSchema } from './dto/narrative.dto';

const recordNarrativeInfluenceInput = z
  .object({
    stateIds: z.array(stringOrNumberIdInputSchema).min(1),
    outcomeEventId: z.number().int().optional(),
    summary: nonEmptyStringInputSchema
  })
  .strict();

/**
 * The tool that records how the campaign's narrative state influenced the current turn. It is
 * listed only when the registry is built with a turn context. An influence without an outcome event
 * waits as a pending influence until the turn finalizes it.
 */
@Injectable()
export class NarrativeInfluenceTools {
  constructor(private readonly commandBus: CommandBus) {}

  @Tool({
    name: 'record_narrative_influence',
    description: 'Record a narrative influence explanation linked to the current turn.',
    input: recordNarrativeInfluenceInput,
    output: narrativeInfluenceExplanationSchema,
    isAvailable: ({ turnContextAvailable }) => turnContextAvailable
  })
  recordNarrativeInfluence(
    input: z.output<typeof recordNarrativeInfluenceInput>,
    session: SessionContext
  ): Promise<z.output<typeof narrativeInfluenceExplanationSchema>> {
    return this.commandBus.execute(new RecordNarrativeInfluenceCommand(session, input));
  }
}
