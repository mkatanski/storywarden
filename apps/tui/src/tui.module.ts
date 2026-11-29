import { Module, type DynamicModule } from '@nestjs/common';
import {
  PlayModule,
  type AppPaths,
  type PlayModuleOptions,
  type UserMachine
} from '@storywarden/play';

/**
 * The TUI's root module: play's runtime, configured from the environment the TUI reads, on the
 * database in the data directory of the user's machine (unless `CODEX_DM_DATA_DIR` names another),
 * and on the system modules and the MCP server bundle it resolves from its own location. `main`
 * takes the facade from the context (`StorywardenService`) and renders the ink app over it.
 */
@Module({})
export class TuiModule {
  static forRoot(
    env: PlayModuleOptions['env'],
    paths: AppPaths,
    machine: UserMachine
  ): DynamicModule {
    return {
      module: TuiModule,
      imports: [
        PlayModule.forRoot({
          env,
          machine,
          systemsRoot: paths.systemsRoot,
          mcpServerEntry: paths.mcpServerEntry
        })
      ]
    };
  }
}
