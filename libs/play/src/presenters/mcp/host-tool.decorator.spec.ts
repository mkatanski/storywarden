import { describe, it } from 'vitest';
import * as z from 'zod';
import { createToolRegistryOf, SESSION_TOOLS } from '@storywarden/core/mcp';
import type { SessionContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import type { HostConnection } from './host-connection';
import { HOST_TOOLS, HostTool } from './host-tool.decorator';

const emptyInput = z.object({});
const countOutput = z.object({ count: z.number() });

describe('@HostTool', () => {
  it('records host tools under their own kind, which a registry of the contexts does not list', () => {
    class StatusTools {
      @HostTool({ name: 'host_status', description: 'x', input: emptyInput, output: countOutput })
      status(
        _input: z.output<typeof emptyInput>,
        connection: HostConnection
      ): Promise<z.output<typeof countOutput>> {
        return Promise.resolve({ count: connection.campaign ? 1 : 0 });
      }
    }

    expect(
      createToolRegistryOf(HOST_TOOLS, [new StatusTools()], { turnContextAvailable: true }).tools
    ).toHaveLength(1);
    expect(SESSION_TOOLS.toolsOf(new StatusTools())).toEqual([]);
  });

  it('rejects, at type level, a host tool whose second parameter is not a connection', () => {
    // The `@ts-expect-error` below fails `npm run check` if TypeScript stops rejecting it.
    class SessionBoundTools {
      // @ts-expect-error -- a host tool takes the client connection, not a session
      @HostTool({ name: 'session_bound', description: 'x', input: emptyInput, output: countOutput })
      sessionBound(
        _input: z.output<typeof emptyInput>,
        session: SessionContext
      ): Promise<z.output<typeof countOutput>> {
        return Promise.resolve({ count: session.sessionId.length });
      }
    }

    expect(HOST_TOOLS.toolsOf(new SessionBoundTools()).map((tool) => tool.name)).toEqual([
      'session_bound'
    ]);
  });
});
