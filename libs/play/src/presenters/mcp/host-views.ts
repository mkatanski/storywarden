import type { z } from 'zod';
import type { sessionInfoSchema } from './dto/host.dto';
import type { HostSession } from './host-connection';

/** The open session as the host tools show it, or null when the connection has none open. */
export function toSessionInfo(
  session: HostSession | undefined
): z.output<typeof sessionInfoSchema> | null {
  return session ? { id: session.session.sessionId, title: session.title } : null;
}
