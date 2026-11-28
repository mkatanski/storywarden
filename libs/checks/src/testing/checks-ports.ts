import { Global, Module, type DynamicModule } from '@nestjs/common';
import { ChecksSystemSource } from '../application/ports/checks-system-source.port';

/** Binds the port `ChecksModule` injects, as `ContextPortsModule` does in the application. */
@Global()
@Module({})
export class ChecksPortsModule {
  static forSpec(ports: { systems: ChecksSystemSource }): DynamicModule {
    return {
      module: ChecksPortsModule,
      providers: [{ provide: ChecksSystemSource, useValue: ports.systems }],
      exports: [ChecksSystemSource]
    };
  }
}
