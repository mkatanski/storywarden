import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { BeginSessionWrapUpCommand } from '../../application/commands/begin-session-wrap-up.command';
import { FailSessionWrapUpCommand } from '../../application/commands/fail-session-wrap-up.command';
import { RecordSessionWrapUpCommand } from '../../application/commands/record-session-wrap-up.command';
import { failStepInputSchema, lifecycleBriefSchema, narrationInputSchema } from './dto/gm.dto';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';
import { toLifecycleBrief } from './host-views';

const beginSessionWrapUpInput = z.object({});

const beginSessionWrapUpOutput = z.object({
  /**
   * `begun` with the brief to narrate from; otherwise the session has ended without a wrap-up:
   * it was closed already, or its brief could not be built (`message` says why).
   */
  status: z.enum(['begun', 'already_ended', 'wrap_up_failed']),
  brief: lifecycleBriefSchema.nullable(),
  message: z.string().nullable()
});

const recordSessionWrapUpOutput = z.object({ status: z.literal('wrapped_up') });

const failSessionWrapUpOutput = z.object({ status: z.literal('failed') });

/**
 * The host tools for the wrap-up of the session the connection has open, which the client's model
 * narrates: begin it, record the narration, or fail it. They dispatch play's wrap-up operations,
 * which the internal GM's `WrapUpSessionHandler` composes. A wrap-up ends its session whether or
 * not it succeeds, so once the session has ended the connection drops it, and the model opens the
 * campaign's next session with `open_session`.
 */
@Injectable()
export class HostWrapUpTools {
  constructor(private readonly commandBus: CommandBus) {}

  @HostTool({
    name: 'begin_session_wrap_up',
    description:
      'Begin the wrap-up that ends the open session: narrate it from the brief, then call ' +
      'record_session_wrap_up. A session that ended already, or whose brief cannot be built, ends ' +
      'without one; call open_session for the next.',
    input: beginSessionWrapUpInput,
    output: beginSessionWrapUpOutput
  })
  async beginSessionWrapUp(
    _input: z.output<typeof beginSessionWrapUpInput>,
    connection: HostConnection
  ): Promise<z.output<typeof beginSessionWrapUpOutput>> {
    const { session } = connection.requireSession();
    const begun = await this.commandBus.execute(new BeginSessionWrapUpCommand(session));

    if (begun.kind === 'begun') {
      return { status: 'begun', brief: toLifecycleBrief(begun.brief), message: null };
    }

    connection.dropSession();

    return begun.kind === 'wrap_up_failed'
      ? { status: 'wrap_up_failed', brief: null, message: begun.message }
      : { status: 'already_ended', brief: null, message: null };
  }

  @HostTool({
    name: 'record_session_wrap_up',
    description:
      'Record your narration of the begun wrap-up, which ends the session; then show the player ' +
      "that narration. Call open_session to play the campaign's next session.",
    input: narrationInputSchema,
    output: recordSessionWrapUpOutput
  })
  async recordSessionWrapUp(
    { narration }: z.output<typeof narrationInputSchema>,
    connection: HostConnection
  ): Promise<z.output<typeof recordSessionWrapUpOutput>> {
    const { session } = connection.requireSession();

    await this.commandBus.execute(new RecordSessionWrapUpCommand(session, narration));
    connection.dropSession();

    return { status: 'wrapped_up' };
  }

  @HostTool({
    name: 'fail_session_wrap_up',
    description:
      'Fail the begun wrap-up, with the reason you cannot narrate it; the session ends all the ' +
      'same.',
    input: failStepInputSchema,
    output: failSessionWrapUpOutput
  })
  async failSessionWrapUp(
    { reason }: z.output<typeof failStepInputSchema>,
    connection: HostConnection
  ): Promise<z.output<typeof failSessionWrapUpOutput>> {
    const { session } = connection.requireSession();

    await this.commandBus.execute(new FailSessionWrapUpCommand(session, reason));
    connection.dropSession();

    return { status: 'failed' };
  }
}
