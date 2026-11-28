import { Query } from '@nestjs/cqrs';
import type { PlayMode } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmRunContext } from '../live-session/gm/gm.types';

/** The turn a GM context is built for: the player's input, the recap before it, and its ids. */
export type TurnContextInput = {
  prompt: string;
  recap: string;
  turnId: string;
  policyVersionId: number;
  playMode: PlayMode;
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
