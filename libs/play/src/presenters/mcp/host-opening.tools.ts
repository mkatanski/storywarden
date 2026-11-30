import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { BeginSessionOpeningCommand } from '../../application/commands/begin-session-opening.command';
import { FailSessionOpeningCommand } from '../../application/commands/fail-session-opening.command';
import { RecordSessionOpeningCommand } from '../../application/commands/record-session-opening.command';
import { GetOpeningKindQuery } from '../../application/queries/get-opening-kind.query';
import { failStepInputSchema, lifecycleBriefSchema, narrationInputSchema } from './dto/gm.dto';
import { GM_INSTRUCTIONS_REMINDER } from './gm-protocol';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';
import { toLifecycleBrief } from './host-views';

const beginSessionOpeningInput = z.object({});

const beginSessionOpeningOutput = z.object({
  /** `new_session` before an opening of the session completed, `resume` after one. */
  openingKind: z.enum(['new_session', 'resume']),
  brief: lifecycleBriefSchema
});

const recordSessionOpeningOutput = z.object({ status: z.literal('recorded') });

const failSessionOpeningOutput = z.object({ status: z.literal('failed') });

/**
 * The host tools for the opening of the session the connection has open, which the client's model
 * narrates as its GM: begin it, record the narration, or fail it. They dispatch play's opening
 * operations, which the internal GM's `NarrateOpeningHandler` composes; the opening's kind is the
 * one the TUI's facade opens with (`GetOpeningKindQuery`), so a session the player has seen open
 * is resumed with a briefing.
 */
@Injectable()
export class HostOpeningTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @HostTool({
    name: 'begin_session_opening',
    description:
      "Begin the open session's opening: a new session's opening scene, or a resumed session's " +
      "briefing before the player's next move. Narrate it from the brief, then call " +
      `record_session_opening. ${GM_INSTRUCTIONS_REMINDER}`,
    input: beginSessionOpeningInput,
    output: beginSessionOpeningOutput
  })
  async beginSessionOpening(
    _input: z.output<typeof beginSessionOpeningInput>,
    connection: HostConnection
  ): Promise<z.output<typeof beginSessionOpeningOutput>> {
    return connection.runInSession(async ({ session }) => {
      const openingKind = await this.queryBus.execute(new GetOpeningKindQuery(session));
      const brief = await this.commandBus.execute(
        new BeginSessionOpeningCommand(session, openingKind)
      );

      return { openingKind, brief: toLifecycleBrief(brief) };
    });
  }

  @HostTool({
    name: 'record_session_opening',
    description:
      'Record your narration of the begun opening, which completes it; then show the player that ' +
      'narration.',
    input: narrationInputSchema,
    output: recordSessionOpeningOutput
  })
  async recordSessionOpening(
    { narration }: z.output<typeof narrationInputSchema>,
    connection: HostConnection
  ): Promise<z.output<typeof recordSessionOpeningOutput>> {
    await connection.runInSession(({ session }) =>
      this.commandBus.execute(new RecordSessionOpeningCommand(session, narration))
    );

    return { status: 'recorded' };
  }

  @HostTool({
    name: 'fail_session_opening',
    description:
      'Fail the begun opening, with the reason you cannot narrate it; it can begin again.',
    input: failStepInputSchema,
    output: failSessionOpeningOutput
  })
  async failSessionOpening(
    { reason }: z.output<typeof failStepInputSchema>,
    connection: HostConnection
  ): Promise<z.output<typeof failSessionOpeningOutput>> {
    await connection.runInSession(({ session }) =>
      this.commandBus.execute(new FailSessionOpeningCommand(session, reason))
    );

    return { status: 'failed' };
  }
}
