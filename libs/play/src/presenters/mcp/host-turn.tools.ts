import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { nonEmptyStringInputSchema } from '@storywarden/core/mcp';
import { BeginGmTurnCommand } from '../../application/commands/begin-gm-turn.command';
import { CompleteGmTurnCommand } from '../../application/commands/complete-gm-turn.command';
import { FailGmTurnCommand } from '../../application/commands/fail-gm-turn.command';
import { contextPacketSchema, narrationInputSchema } from './dto/gm.dto';
import { GM_INSTRUCTIONS_REMINDER } from './gm-protocol';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';

const beginTurnInput = z.object({
  playerInput: nonEmptyStringInputSchema
});

const beginTurnOutput = z.object({
  turnId: z.string().min(1),
  contextPacket: contextPacketSchema
});

const completeTurnOutput = z.object({ status: z.literal('completed') });

const failTurnInput = z.object({
  turnId: nonEmptyStringInputSchema.optional()
});

const failTurnOutput = z.object({ status: z.literal('failed') });

/**
 * The host tools for the GM turns of the session the connection has open, which the client's model
 * narrates: begin a turn with the player's message, complete it with the narration, or fail it.
 * They dispatch play's turn operations, which the internal GM's `PlayTurnHandler` composes. A
 * turn's brief carries only the session's state, not the standing instructions: the client keeps
 * the chat, and `open_session` handed it those.
 */
@Injectable()
export class HostTurnTools {
  constructor(private readonly commandBus: CommandBus) {}

  @HostTool({
    name: 'begin_turn',
    description:
      "Begin the GM turn that answers one player message: logs the message and returns the turn's " +
      "id and the session's state to narrate from. Run the mechanics with the session tools, then " +
      `call complete_turn. ${GM_INSTRUCTIONS_REMINDER}`,
    input: beginTurnInput,
    output: beginTurnOutput
  })
  async beginTurn(
    { playerInput }: z.output<typeof beginTurnInput>,
    connection: HostConnection
  ): Promise<z.output<typeof beginTurnOutput>> {
    const { turn, brief } = await connection.runInSession(({ session }) =>
      this.commandBus.execute(new BeginGmTurnCommand(session, playerInput))
    );

    return { turnId: turn.turnId, contextPacket: brief.contextPacket };
  }

  @HostTool({
    name: 'complete_turn',
    description:
      'Complete the begun turn with your narration, which is logged and added to the recap; then ' +
      'show the player that narration.',
    input: narrationInputSchema,
    output: completeTurnOutput
  })
  async completeTurn(
    { narration }: z.output<typeof narrationInputSchema>,
    connection: HostConnection
  ): Promise<z.output<typeof completeTurnOutput>> {
    await connection.runInSession(({ session }) =>
      this.commandBus.execute(new CompleteGmTurnCommand(session, narration))
    );

    return { status: 'completed' };
  }

  @HostTool({
    name: 'fail_turn',
    description:
      'Fail the turn in progress, begun or implicit, when it cannot be completed; its pending ' +
      'narrative influences are discarded. With turnId, only that turn.',
    input: failTurnInput,
    output: failTurnOutput
  })
  async failTurn(
    { turnId }: z.output<typeof failTurnInput>,
    connection: HostConnection
  ): Promise<z.output<typeof failTurnOutput>> {
    await connection.runInSession(({ session }) =>
      this.commandBus.execute(new FailGmTurnCommand(session, turnId))
    );

    return { status: 'failed' };
  }
}
