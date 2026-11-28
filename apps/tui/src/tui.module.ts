import { Module, type DynamicModule } from '@nestjs/common';
import { PlayModule, type AppPaths, type PlayModuleOptions } from '@storywarden/play';

/**
 * The TUI's root module: play's runtime, configured from the environment the TUI reads, on the
 * system modules and the MCP server bundle it resolves from its own location. `main` takes the
 * facade from the context (`StorywardenService`) and renders the ink app over it.
 */
@Module({})
export class TuiModule {
  static forRoot(env: PlayModuleOptions['env'], paths: AppPaths): DynamicModule {
    return {
      module: TuiModule,
      imports: [
        PlayModule.forRoot({
          env,
          systemsRoot: paths.systemsRoot,
          mcpServerEntry: paths.mcpServerEntry
        })
      ]
    };
  }
}
