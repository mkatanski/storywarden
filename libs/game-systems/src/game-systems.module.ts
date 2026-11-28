import { Module, type DynamicModule } from '@nestjs/common';
import { ModuleInspector } from './application/ports/module-inspector.port';
import { BuiltInAdvancementProviders } from './infrastructure/built-in-advancement-providers';
import { FileSystemModuleInspector } from './infrastructure/filesystem-module-inspector';
import { GameSystemRegistry } from './infrastructure/game-system-registry';
import { GameSystemsOptions } from './infrastructure/game-systems-options';

/** What `GameSystemsModule` is configured with: the folder of the installed system modules. */
export type GameSystemsModuleOptions = {
  readonly systemsRoot: string;
};

/**
 * The game systems context: the systems root the app passes in (`GameSystemsOptions`), the
 * built-in advancement providers, the registry of the installed system modules, which discovers,
 * validates and loads them under that root, and the module inspector the authoring checker reads
 * module folders with. It imports no context module, so module-check can boot it on its own.
 */
@Module({})
export class GameSystemsModule {
  static forRoot({ systemsRoot }: GameSystemsModuleOptions): DynamicModule {
    return {
      module: GameSystemsModule,
      providers: [
        { provide: GameSystemsOptions, useValue: new GameSystemsOptions(systemsRoot) },
        BuiltInAdvancementProviders,
        GameSystemRegistry,
        { provide: ModuleInspector, useClass: FileSystemModuleInspector }
      ],
      exports: [
        GameSystemsOptions,
        BuiltInAdvancementProviders,
        GameSystemRegistry,
        ModuleInspector
      ]
    };
  }
}
