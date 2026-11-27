import {
  type AdvancementDerivedStateProviderRegistry,
  withLookupCheck
} from '#domains/actors/index.js';
import { dnd5eSrdV1Provider } from '#plugins/dnd5e-srd-v1/index.js';

/**
 * The advancement-derived-state providers the platform ships, keyed by provider id. Provider code
 * is system-specific and lives in `src/plugins/`; this is the one place that registers it, and
 * `use-cases/` is the one layer that may import a plugin. The use-case entry points pass this
 * registry down to module validation and the derived-state service; the domains never import a
 * provider.
 */
export const builtInAdvancementProviders: AdvancementDerivedStateProviderRegistry = {
  [dnd5eSrdV1Provider.id]: withLookupCheck(dnd5eSrdV1Provider)
};
