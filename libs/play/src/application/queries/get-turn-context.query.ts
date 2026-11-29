import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmRunContext } from '../live-session/gm/gm.types';

/** The turn a GM context is built for: the player's input and the recap before it. */
export type TurnContextInput = {
  prompt: string;
  recap: string;
};

/** The GM context of a free-text turn of the session, with the rules that match the input. */
export class GetTurnContextQuery extends Query<GmRunContext> {
  constructor(
    readonly session: SessionContext,
    readonly input: TurnContextInput
  ) {
    super();
  }
}
