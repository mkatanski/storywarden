import {
  type AdvancementDerivedStateProviderRegistry,
  withLookupCheck
} from '@storywarden/characters';
import { dnd5eSrdV1Provider } from '@storywarden/plugin-dnd5e-srd-v1';

/**
 * The advancement-derived-state providers the platform ships, keyed by provider id. Provider code
 * is system-specific and lives in `libs/plugins/`; this is the one place that registers it, and
 * game-systems is the one library that may import a plugin. The use-case entry points pass this
 * registry down to module validation and the derived-state service; the other libraries never
 * import a provider.
 */
export const builtInAdvancementProviders: AdvancementDerivedStateProviderRegistry = {
  [dnd5eSrdV1Provider.id]: withLookupCheck(dnd5eSrdV1Provider)
};
