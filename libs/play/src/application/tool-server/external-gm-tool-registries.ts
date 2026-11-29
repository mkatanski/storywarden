import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { RegisteredTool, SessionTool, SessionToolRegistry } from '@storywarden/core/mcp';
import type { SessionContext } from '@storywarden/shared/domain';
import { EnsureTurnCommand } from '../commands/ensure-turn.command';
import { sessionContextOf } from '../play-contexts';
import { ToolRegistries } from './tool-registries';

/**
 * The tools of live sessions that an external GM drives, every tool in `TOOL_PROVIDERS` order with
 * the turn context available. Before a call runs, the session gets a turn in progress
 * (`EnsureTurnCommand`): the turn the GM began, or an implicit turn opened for the call. The call
 * runs on a session value whose turn is that one, so every event it appends carries it, even when
 * the GM begins or completes a turn while the call runs.
 */
@Injectable()
export class ExternalGmToolRegistries {
  constructor(
    private readonly toolRegistries: ToolRegistries,
    private readonly commandBus: CommandBus
  ) {}

  /** The tools of the live session `session` opened for an external GM. */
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

  /** `tool`, bound to `session`, each call in the session's turn in progress. */
  private inTurn(tool: RegisteredTool, session: SessionContext): SessionTool {
    const { commandBus } = this;

    return {
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output: tool.output,
      async invoke(rawInput) {
        const turn = await commandBus.execute(new EnsureTurnCommand(session, tool.name));

        return tool.invoke(
          rawInput,
          sessionContextOf(session, session.sessionId, () => turn)
        );
      }
    };
  }
}
