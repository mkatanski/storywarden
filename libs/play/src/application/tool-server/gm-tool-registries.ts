import { Injectable } from '@nestjs/common';
import type { RegisteredTool, SessionTool, SessionToolRegistry } from '@storywarden/core/mcp';
import type { SessionContext } from '@storywarden/shared/domain';
import { TurnChanges } from '../live-session/turn-changes';
import { ToolRegistries } from './tool-registries';

/**
 * The tools of a live session's GM, every tool in `TOOL_PROVIDERS` order with the turn context
 * available: the internal GM's, in process, and an external GM's, which the MCP server serves.
 * Each call runs as one turn change of the session (`TurnChanges.runToolCall`): with no turn in
 * progress, as in the opening and the wrap-up, a tool that writes opens an implicit turn first,
 * and a read-only tool runs in none; no turn begins or ends while a call runs. So one session's
 * calls run one at a time, in the order they came, which a session with one GM and one database
 * connection loses little by.
 *
 * It serves only the tools of the contexts' tool classes, `TOOL_PROVIDERS`, through
 * `ToolRegistries`. Tools that dispatch play's turn, opening or wrap-up commands, or open and choose
 * sessions, must not run through it: their commands queue turn changes of the same session, which
 * would wait for the call forever. Play's own tools therefore have a registry of their own
 * (`HOST_TOOL_PROVIDERS`, served by `HostToolRegistries`), and take the client connection instead
 * of a session, so none of them can reach this wrapper. The internal GM's runs are no turn changes
 * either (`PlayTurnHandler`, `NarrateOpeningHandler`, `WrapUpSessionHandler`), so its calls never
 * wait on the run that made them.
 */
@Injectable()
export class GmToolRegistries {
  constructor(
    private readonly toolRegistries: ToolRegistries,
    private readonly turnChanges: TurnChanges
  ) {}

  /** The tools of the live session `session` opened, for its GM. */
  forSession(session: SessionContext): SessionToolRegistry {
    const tools = this.toolRegistries
      .create({ turnContextAvailable: true })
      .tools.map((tool) => this.inTurn(tool, session));
    const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

    return {
      tools,
      execute(name, input) {
        const tool = toolsByName.get(name);

        if (!tool) {
          return Promise.reject(new Error(`Unknown tool: ${name}`));
        }

        return tool.invoke(input);
      }
    };
  }

  /** `tool`, bound to `session`, each call a turn change in the session's turn in progress. */
  private inTurn(tool: RegisteredTool, session: SessionContext): SessionTool {
    const { turnChanges } = this;

    return {
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output: tool.output,
      readOnly: tool.readOnly,
      destructive: tool.destructive,
      hidesResult: tool.hidesResult,
      invoke(rawInput) {
        return turnChanges.runToolCall(session, tool, () => tool.invoke(rawInput, session));
      }
    };
  }
}
