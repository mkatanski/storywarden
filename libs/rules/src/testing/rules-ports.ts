import { Global, Module, type DynamicModule } from '@nestjs/common';
import { RulesSystemSource } from '../application/ports/rules-system-source.port';

/** Binds the port `RulesModule` injects, as `ContextPortsModule` does in the application. */
@Global()
@Module({})
export class RulesPortsModule {
  static forSpec(ports: { systems: RulesSystemSource }): DynamicModule {
    return {
      module: RulesPortsModule,
      providers: [{ provide: RulesSystemSource, useValue: ports.systems }],
      exports: [RulesSystemSource]
    };
  }
}
