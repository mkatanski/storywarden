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
    destructive: contract.destructive,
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
 * A call that the session refuses because it ended drops the session from the connection and
 * names `open_session` (`HostConnection.runInSession`), for session and host tools alike.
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
    private readonly connectionServices: HostConnectionServices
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
        bindTool(tool, (rawInput) =>
          connection.runInSession(({ tools: sessionTools }) =>
            sessionTools.execute(tool.name, rawInput)
          )
        )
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
}
