import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { GameSystemsModule, type GameSystemsModuleOptions } from '@storywarden/game-systems';

/**
 * module-check's root module: game-systems on the systems root the CLI resolves from its own
 * location, whose `CheckModulesQuery` checks the modules under it, and the query bus it runs on.
 * It opens no database and reads no environment, because a module check needs neither.
 */
@Module({})
export class ModuleCheckModule {
  static forRoot(options: GameSystemsModuleOptions): DynamicModule {
    return {
      module: ModuleCheckModule,
      // The app does not import `PlayModule`, so it brings the buses game-systems' handlers need.
      imports: [CqrsModule.forRoot(), GameSystemsModule.forRoot(options)]
    };
  }
}
