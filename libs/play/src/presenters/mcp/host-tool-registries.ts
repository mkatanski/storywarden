import type { QueryBus } from '@nestjs/cqrs';
import { GetSessionQuery } from '@storywarden/campaigns';
import {
  createToolRegistryOf,
  type RegisteredTool,
  type SessionTool,
  type SessionToolRegistry,
  type ToolContract,
  type ToolProvider,
  type ToolRegistry
} from '@storywarden/core/mcp';
import type { ToolRegistries } from '../../application/tool-server/tool-registries';
import { HostConnection, type HostConnectionServices } from './host-connection';
import { HOST_TOOLS } from './host-tool.decorator';

/** Every session tool runs in a turn, begun or implicit, so the turn context is available. */
const REGISTRY_OPTIONS = { turnContextAvailable: true };

/** `contract`'s fields, with `invoke` for its calls. */
function bindTool(
  contract: ToolContract,
  invoke: (rawInput: unknown) => Promise<Record<string, unknown>>
): SessionTool {
  return {
    name: contract.name,
    description: contract.description,
    input: contract.input,
    output: contract.output,
    readOnly: contract.readOnly,
    hidesResult: contract.hidesResult,
    invoke
  };
}

/** Refuses two tools of one name: the MCP server lists every tool under its own name. */
function assertUniqueNames(tools: readonly ToolContract[]): void {
  const names = new Set<string>();

  for (const { name } of tools) {
    if (names.has(name)) {
      throw new Error(`Duplicate tool name: ${name}`);
    }

    names.add(name);
  }
}

/**
 * The tools of the MCP server's host mode, for each client connection: play's own tools
 * (`HOST_TOOL_PROVIDERS`), bound to the connection, then every tool of the contexts
 * (`TOOL_PROVIDERS`), bound to the session the connection has open. Both lists are fixed, so a
 * client sees every tool at all times, also before a session is open: a session tool called then
 * fails with an error that names `open_session`. A session tool runs through the live session's
 * external GM tools, so one that writes runs in a turn, begun or implicit. Play's own tools never
 * run through that wrapper, because their commands queue turn changes of the session themselves;
 * a host character write in an open session queues its own (`HostConnection.writeCharacters`).
 *
 * It holds no connection: `connect()` makes one, which the registry it returns holds for the
 * caller, the app that serves the client.
 */
export class HostToolRegistries {
  private readonly hostTools: ToolRegistry<HostConnection>;
  private readonly sessionTools: readonly RegisteredTool[];

  constructor(
    hostToolProviders: readonly ToolProvider[],
    toolRegistries: ToolRegistries,
    private readonly connectionServices: HostConnectionServices,
    private readonly queryBus: QueryBus
  ) {
    this.hostTools = createToolRegistryOf(HOST_TOOLS, hostToolProviders, REGISTRY_OPTIONS);
    this.sessionTools = toolRegistries.create(REGISTRY_OPTIONS).tools;
    assertUniqueNames([...this.hostTools.tools, ...this.sessionTools]);
  }

  /**
   * The tools of a new client connection, which plays nothing yet: play's tools first, then the
   * session tools, each in its registration order.
   */
  connect(): SessionToolRegistry {
    const connection = new HostConnection(this.connectionServices);
    const tools = [
      ...this.hostTools.tools.map((tool) =>
        bindTool(tool, (rawInput) => tool.invoke(rawInput, connection))
      ),
      ...this.sessionTools.map((tool) =>
        bindTool(tool, (rawInput) => this.runSessionTool(connection, tool.name, rawInput))
      )
    ];
    const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

    return {
      tools,
      execute(name, input) {
        const tool = toolsByName.get(name);

        return tool ? tool.invoke(input) : Promise.reject(new Error(`Unknown tool: ${name}`));
      }
    };
  }

  /**
   * Runs the session tool `name` in the session the connection has open. A call that a session
   * refuses because it ended drops the session from the connection, and tells the model to open
   * the next one.
   */
  private async runSessionTool(
    connection: HostConnection,
    name: string,
    rawInput: unknown
  ): Promise<Record<string, unknown>> {
    const { session, tools } = connection.requireSession();

    try {
      return await tools.execute(name, rawInput);
    } catch (error) {
      if (await this.hasEnded(session.sessionId)) {
        connection.dropSession();
        throw new Error(
          `Session ${session.sessionId} has ended: call open_session to open the campaign's next session.`,
          { cause: error }
        );
      }

      throw error;
    }
  }

  /** Whether the session's row says it ended; a lookup that fails says nothing, so it is false. */
  private async hasEnded(sessionId: string): Promise<boolean> {
    try {
      return (await this.queryBus.execute(new GetSessionQuery(sessionId))).status === 'closed';
    } catch {
      return false;
    }
  }
}
