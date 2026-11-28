import { Global, Module, type DynamicModule } from '@nestjs/common';
import type { NarrativeDefinitionsDocument } from '../domain/narrative.types';
import {
  NarrativeSystemSource,
  type NarrativeSystem
} from '../application/ports/narrative-system-source.port';

/**
 * The system source game-systems binds, for specs: every pin reads one module, with the narrative
 * definitions the spec hands in, or without any.
 */
export class StaticNarrativeSystemSource extends NarrativeSystemSource {
  constructor(private readonly definitions?: NarrativeDefinitionsDocument) {
    super();
  }

  override get(): NarrativeSystem {
    return this.definitions ? { narrative: { definitions: this.definitions } } : {};
  }
}

/** Binds the port `NarrativeModule` injects, as `ContextPortsModule` does in the application. */
@Global()
@Module({})
export class NarrativePortsModule {
  static forSpec(systems: NarrativeSystemSource): DynamicModule {
    return {
      module: NarrativePortsModule,
      providers: [{ provide: NarrativeSystemSource, useValue: systems }],
      exports: [NarrativeSystemSource]
    };
  }
}
