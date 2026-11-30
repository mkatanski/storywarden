import { Module, type DynamicModule } from '@nestjs/common';
import {
  PlayModule,
  type AppPaths,
  type PlayModuleOptions,
  type UserMachine
} from '@storywarden/play';
import { AiModule } from '@storywarden/play/ai-providers';

/**
 * The TUI's root module: play's runtime, configured from the environment the TUI reads, on the
 * database in the data directory of the user's machine (unless `STORYWARDEN_DATA_DIR` names
 * another), and on the system modules it resolves from its own location. Every session the TUI
 * opens runs the internal GM, so play runs on `AiModule`, the adapter of the provider the
 * environment names, and the context refuses to start when it names none. `main` takes the facade
 * from the context (`StorywardenService`) and renders the ink app over it.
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
          ai: AiModule
        })
      ]
    };
  }
}
