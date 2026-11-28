import { Query } from '@nestjs/cqrs';
import type { PlayMode } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmLifecycleContext } from '../live-session/gm/gm.types';
import type { OpeningKind } from '../live-session/live-session.types';

/** The narration a GM lifecycle context is built for, and the session's recap. */
export type LifecycleContextInput = {
  recap: string;
  lifecycleKind: 'session_opening' | 'session_wrap_up';
  openingKind?: OpeningKind;
  playMode: PlayMode;
};

/** The GM context of the session's opening or wrap-up, with the lifecycle prompt fragments. */
export class GetLifecycleContextQuery extends Query<GmLifecycleContext> {
  constructor(
    readonly session: SessionContext,
    readonly input: LifecycleContextInput
  ) {
    super();
  }
}
