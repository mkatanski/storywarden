import type { z } from 'zod';
import type { GmBrief } from '../../application/live-session/gm/gm-brief';
import type { sessionInfoSchema } from './dto/host.dto';
import type { lifecycleBriefSchema } from './dto/gm.dto';
import type { HostSession } from './host-connection';

/** The open session as the host tools show it, or null when the connection has none open. */
export function toSessionInfo(
  session: HostSession | undefined
): z.output<typeof sessionInfoSchema> | null {
  return session ? { id: session.session.sessionId, title: session.title } : null;
}

/** The brief of the session's opening or wrap-up as the host tools hand it to the client's model. */
export function toLifecycleBrief(brief: GmBrief): z.output<typeof lifecycleBriefSchema> {
  return {
    request: brief.request,
    instructions: brief.instructions,
    contextPacket: brief.contextPacket,
    locale: brief.locale ?? null
  };
}
