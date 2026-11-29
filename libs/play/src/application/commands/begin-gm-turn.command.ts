import { Command } from '@nestjs/cqrs';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import type { GmBrief } from '../live-session/gm/gm-brief';

/** A GM turn begun: the turn every event of the turn carries, and the brief its GM narrates from. */
export type BegunGmTurn = {
  turn: TurnMetadata;
  brief: GmBrief;
};

/**
 * Begin a GM turn of the live session with the player's input: start the turn, log the input and
 * make the turn the session's turn in progress. A begun turn still in progress refuses it; an
 * implicit turn in progress ends first.
 */
export class BeginGmTurnCommand extends Command<BegunGmTurn> {
  constructor(
    readonly session: SessionContext,
    readonly input: string
  ) {
    super();
  }
}
