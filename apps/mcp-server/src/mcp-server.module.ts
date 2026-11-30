import { Module, type DynamicModule } from '@nestjs/common';
import type { CharacterRulesLookups } from '@storywarden/characters';
import { AgentRuntimeModule, UnconfiguredAgentRuntime } from '@storywarden/core/ai';
import { PlayModule } from '@storywarden/play';
import type { McpServerPaths } from './mcp-server-args';
import { StdioServer } from './stdio-server';

/**
 * Why the server's agent runtime runs nothing. No host tool reaches play's internal GM today; if
 * one ever did, `STORYWARDEN_PROVIDER` would not help, because the server binds no provider
 * adapter.
 */
export const MCP_SERVER_RUNS_NO_GM =
  "The Storywarden MCP server runs no GM of its own: the MCP client's model is the GM.";

export type McpServerModuleOptions = {
  /**
   * Replaces the character rules lookups that the pinned modules' advancement providers serve;
   * specs pass their own.
   */
  readonly characterRulesLookups?: CharacterRulesLookups;
};

/**
 * The root module of the MCP server process: the runtime on the database file and the system
 * modules of `paths`, and the server that serves play's host tools and the session tools on stdio.
 * The process runs no GM of its own: the client's model is the GM. So the configuration reads an
 * empty environment, and play's agent runtime is `UnconfiguredAgentRuntime`, which rejects any run
 * with `MCP_SERVER_RUNS_NO_GM`. Without `AiModule`, the bundle carries no provider SDK.
 */
@Module({})
export class McpServerModule {
  static forRoot(
    paths: McpServerPaths,
    { characterRulesLookups }: McpServerModuleOptions = {}
  ): DynamicModule {
    return {
      module: McpServerModule,
      imports: [
        PlayModule.forRoot({
          env: {},
          dataFile: paths.dataFile,
          systemsRoot: paths.systemsRoot,
          ai: AgentRuntimeModule.forRuntime(new UnconfiguredAgentRuntime(MCP_SERVER_RUNS_NO_GM)),
          characterRulesLookups
        })
      ],
      providers: [StdioServer]
    };
  }
}
