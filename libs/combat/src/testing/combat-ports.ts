import { Global, Module, type DynamicModule } from '@nestjs/common';
import { CombatSystemSource } from '../application/ports/combat-system-source.port';

/** Binds the port `CombatModule` injects, as `ContextPortsModule` does in the application. */
@Global()
@Module({})
export class CombatPortsModule {
  static forSpec(ports: { systems: CombatSystemSource }): DynamicModule {
    return {
      module: CombatPortsModule,
      providers: [{ provide: CombatSystemSource, useValue: ports.systems }],
      exports: [CombatSystemSource]
    };
  }
}
