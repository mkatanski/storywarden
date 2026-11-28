import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { Narration } from '../api/views.types';

/** Play one free-text turn of the live session: the GM narrates what follows the player's input. */
export class PlayTurnCommand extends Command<Narration> {
  constructor(
    readonly session: SessionContext,
    readonly input: string
  ) {
    super();
  }
}
