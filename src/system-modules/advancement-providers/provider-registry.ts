import { z } from 'zod';
import { dnd5eSrdV1Provider } from './dnd5e-srd-v1.js';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  RegisteredAdvancementDerivedStateProvider
} from '#domains/actors/advancement/types.js';
import { resolveAdvancementDerivedStateProviderFrom } from '#domains/actors/advancement/resolve-provider.js';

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

/**
 * The providers the platform ships, keyed by provider id. Composition passes this map to the
 * advancement-derived-state service.
 */
export const builtInAdvancementDerivedStateProviders: Partial<
  Record<string, RegisteredAdvancementDerivedStateProvider>
> = {
  [dnd5eSrdV1Provider.id]: withLookupCheck(dnd5eSrdV1Provider)
};

export function hasAdvancementDerivedStateProvider(
  id: string,
  overrides?: Record<string, RegisteredAdvancementDerivedStateProvider>
) {
  return !!(overrides?.[id] ?? builtInAdvancementDerivedStateProviders[id]);
}

export function resolveAdvancementDerivedStateProvider(
  id: string,
  overrides?: Record<string, RegisteredAdvancementDerivedStateProvider>
) {
  return (
    overrides?.[id] ??
    resolveAdvancementDerivedStateProviderFrom(id, builtInAdvancementDerivedStateProviders)
  );
}
