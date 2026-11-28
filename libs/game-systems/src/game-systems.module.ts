import { Module, type DynamicModule } from '@nestjs/common';
import { AdvancementProviders } from '@storywarden/characters';
import { GameSystemsOptions } from './application/game-systems-options';
import { ModuleInspector } from './application/ports/module-inspector.port';
import { SystemModuleCatalog } from './application/ports/system-module-catalog.port';
import { CheckModulesHandler } from './application/queries/check-modules.handler';
import { GetSystemModuleHandler } from './application/queries/get-system-module.handler';
import { ListInstalledSystemsHandler } from './application/queries/list-installed-systems.handler';
import { BuiltInAdvancementProviders } from './infrastructure/built-in-advancement-providers';
import { FileSystemModuleInspector } from './infrastructure/filesystem-module-inspector';
import { GameSystemRegistry } from './infrastructure/game-system-registry';

/** What `GameSystemsModule` is configured with: the folder of the installed system modules. */
export type GameSystemsModuleOptions = {
  readonly systemsRoot: string;
};

/**
 * The game systems context: the systems root the app passes in (`GameSystemsOptions`), the
 * built-in advancement providers, the registry of the installed system modules, which discovers,
 * validates and loads them under that root, and the module inspector the authoring checker reads
 * module folders with. Listing the
 * installed modules, loading a pinned one and checking them for module:check are queries, whose
 * handlers the buses of the root module's `CqrsModule` find here. It imports no context module, so
 * module-check can boot it on its own.
 */
@Module({})
export class GameSystemsModule {
  static forRoot({ systemsRoot }: GameSystemsModuleOptions): DynamicModule {
    return {
      module: GameSystemsModule,
      providers: [
        { provide: GameSystemsOptions, useValue: new GameSystemsOptions(systemsRoot) },
        BuiltInAdvancementProviders,
        // Each class extends the one port it serves, so the alias hands out the same instance. The
        // module check reads the providers through characters' port, bound here for this module
        // alone: `ContextPortsModule` binds it for the other contexts.
        { provide: AdvancementProviders, useExisting: BuiltInAdvancementProviders },
        GameSystemRegistry,
        { provide: SystemModuleCatalog, useExisting: GameSystemRegistry },
        { provide: ModuleInspector, useClass: FileSystemModuleInspector },
        ListInstalledSystemsHandler,
        GetSystemModuleHandler,
        CheckModulesHandler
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
