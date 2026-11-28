import { Module, type DynamicModule } from '@nestjs/common';
import { CampaignsModule } from '@storywarden/campaigns';
import type { CharacterRulesLookups } from '@storywarden/characters';
import { PlayModule, type McpServerProcessOptions } from '@storywarden/play';
import { McpServerArgs } from './mcp-server-args';
import { SessionTools } from './session-tools';
import { StdioServer } from './stdio-server';

export type McpServerModuleOptions = {
  /**
   * Replaces the character rules lookups that the pinned module's advancement provider serves;
   * specs pass their own.
   */
  readonly characterRulesLookups?: CharacterRulesLookups;
};

/**
 * The root module of the MCP server process, for the one session its arguments name: the runtime
 * on the session's database file, and the providers that serve the session's tools on stdio. The
 * process runs no agent, so the configuration reads an empty environment.
 */
@Module({})
export class McpServerModule {
  static forSession(
    args: McpServerProcessOptions,
    { characterRulesLookups }: McpServerModuleOptions = {}
  ): DynamicModule {
    return {
      module: McpServerModule,
      imports: [
        PlayModule.forRoot({
          env: {},
          dataFile: args.dataFile,
          systemsRoot: args.systemsRoot,
          characterRulesLookups
        }),
        // The campaign and session the arguments name are checked against their rows.
        CampaignsModule
      ],
      providers: [
        { provide: McpServerArgs, useValue: new McpServerArgs(args) },
        SessionTools,
        StdioServer
      ]
    };
  }
}
