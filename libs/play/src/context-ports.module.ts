import { Global, Module, type DynamicModule } from '@nestjs/common';
import { AdvancementProviders } from '@storywarden/characters';
import { BuiltInAdvancementProviders } from '@storywarden/game-systems';

/**
 * The bindings of the ports that point up the dependency graph: a port one context owns and a
 * context that depends on it implements, such as the advancement providers and the system
 * definitions `game-systems` serves. Neither context module can bind such a port without importing
 * the other, so the bindings live here, in the library that depends on every context.
 */
@Global()
@Module({})
export class ContextPortsModule {
  /**
   * The bindings over the `GameSystemsModule` that `PlayModule` configures; importing that same
   * dynamic module keeps one instance of each of its providers.
   */
  static forRoot(gameSystems: DynamicModule): DynamicModule {
    return {
      module: ContextPortsModule,
      imports: [gameSystems],
      providers: [
        // A class that serves one port extends it, so the alias hands out the same instance.
        { provide: AdvancementProviders, useExisting: BuiltInAdvancementProviders }
      ],
      exports: [AdvancementProviders]
    };
  }
}
