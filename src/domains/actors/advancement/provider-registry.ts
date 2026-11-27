import { z } from 'zod';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  AdvancementDerivedStateProviderRegistry,
  RegisteredAdvancementDerivedStateProvider
} from './types.js';

/**
 * Erases a provider's lookup type so it can sit in a registry next to other providers. The
 * returned `compile` parses the lookup with the provider's `lookupSchema` first, so a lookup of
 * the wrong shape fails with a clear error instead of inside the provider.
 */
export function withLookupCheck<TLookup extends AdvancementDerivedStateLookup>(
  provider: AdvancementDerivedStateProvider<TLookup>
): RegisteredAdvancementDerivedStateProvider {
  return {
    id: provider.id,
    version: provider.version,
    ...(provider.createDefaultLookup ? { createDefaultLookup: provider.createDefaultLookup } : {}),
    compile(input) {
      const lookup = provider.lookupSchema.safeParse(input.lookup);

      if (!lookup.success) {
        throw new Error(
          `Invalid lookup for advancement-derived-state provider ${provider.id}: ${z.prettifyError(lookup.error)}`,
          { cause: lookup.error }
        );
      }

      return provider.compile({ ...input, lookup: lookup.data });
    }
  };
}

export function hasAdvancementDerivedStateProvider(
  id: string,
  providers: AdvancementDerivedStateProviderRegistry
) {
  return providers[id] !== undefined;
}

/**
 * Looks up an advancement-derived-state provider by id in the given registry. The caller
 * supplies the registry, so the actors domain never depends on which providers an app ships.
 */
export function resolveAdvancementDerivedStateProviderFrom(
  id: string,
  providers: AdvancementDerivedStateProviderRegistry
): RegisteredAdvancementDerivedStateProvider {
  const provider = providers[id];

  if (!provider) {
    throw new Error(`Unknown advancement-derived-state provider: ${id}`);
  }

  return provider;
}
