import { Module, type DynamicModule } from '@nestjs/common';
import { GameSystemsModule, type GameSystemsModuleOptions } from '@storywarden/game-systems';
import { ModuleCheckRunner } from './module-check-runner';

/**
 * module-check's root module: game-systems on the systems root the CLI resolves from its own
 * location, and the runner that checks the modules under it. It opens no database and reads no
 * environment, because a module check needs neither.
 */
@Module({})
export class ModuleCheckModule {
  static forRoot(options: GameSystemsModuleOptions): DynamicModule {
    return {
      module: ModuleCheckModule,
      imports: [GameSystemsModule.forRoot(options)],
      providers: [ModuleCheckRunner]
    };
  }
}
