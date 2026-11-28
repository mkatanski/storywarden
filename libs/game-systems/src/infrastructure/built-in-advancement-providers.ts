import { Injectable } from '@nestjs/common';
import {
  AdvancementProviders,
  type AdvancementDerivedStateProviderRegistry,
  withLookupCheck
} from '@storywarden/characters';
import { dnd5eSrdV1Provider } from '@storywarden/plugin-dnd5e-srd-v1';

/**
 * The advancement-derived-state providers the platform ships, keyed by provider id. Provider code
 * is system-specific and lives in `libs/plugins/`; this is the one place that registers it, and
 * game-systems is the one library that may import a plugin. Module loading and validation use
 * this registry, and the derived-state service gets it through characters' `AdvancementProviders`
 * port, which `ContextPortsModule` binds here.
 */
@Injectable()
export class BuiltInAdvancementProviders extends AdvancementProviders {
  override readonly registry: AdvancementDerivedStateProviderRegistry = {
    [dnd5eSrdV1Provider.id]: withLookupCheck(dnd5eSrdV1Provider)
  };
}
