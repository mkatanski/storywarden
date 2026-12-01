import { z } from 'zod';
import { InvalidAdvancementLookupError } from '../../domain/invalid-advancement-lookup.error';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  AdvancementDerivedStateProviderRegistry,
  RegisteredAdvancementDerivedStateProvider
} from '../ports/advancement-providers.port';
import type { AdvancementDerivedStateSystem } from '../ports/characters-system-source.port';

/**
 * Parses `lookup` with the provider's `lookupSchema`, so a lookup of the wrong shape fails with
 * `InvalidAdvancementLookupError` instead of inside the provider.
 */
function checkedLookup<TLookup extends AdvancementDerivedStateLookup>(
  provider: AdvancementDerivedStateProvider<TLookup>,
  lookup: AdvancementDerivedStateLookup
): TLookup {
  const parsed = provider.lookupSchema.safeParse(lookup);

  if (!parsed.success) {
    throw new InvalidAdvancementLookupError(
      provider.id,
      z.prettifyError(parsed.error),
      parsed.error
    );
  }

  return parsed.data;
}

/**
 * Erases a provider's lookup type so it can sit in a registry next to other providers. The
 * returned `compile`, `ownedCollectionRules` and `encounterEntityDerivedCache` parse the lookup
 * with the provider's `lookupSchema` first, so a lookup of the wrong shape fails with
 * `InvalidAdvancementLookupError` instead of inside the provider.
 */
export function withLookupCheck<TLookup extends AdvancementDerivedStateLookup>(
  provider: AdvancementDerivedStateProvider<TLookup>
): RegisteredAdvancementDerivedStateProvider {
  const { ownedCollectionRules, encounterEntityDerivedCache } = provider;

  return {
    id: provider.id,
    version: provider.version,
    ...(provider.createLookup ? { createLookup: provider.createLookup } : {}),
    compile(input) {
      return provider.compile({ ...input, lookup: checkedLookup(provider, input.lookup) });
    },
    ...(ownedCollectionRules
      ? {
          ownedCollectionRules: (input) =>
            ownedCollectionRules({ ...input, lookup: checkedLookup(provider, input.lookup) })
        }
      : {}),
    ...(encounterEntityDerivedCache
      ? {
          encounterEntityDerivedCache: (input) =>
            encounterEntityDerivedCache({ ...input, lookup: checkedLookup(provider, input.lookup) })
        }
      : {})
  };
}

/**
 * The registry's own entry for `id`. Only own properties count, so an id such as `constructor`
 * never resolves to something the registry inherits from `Object.prototype`.
 */
function findProvider(
  id: string,
  providers: AdvancementDerivedStateProviderRegistry
): RegisteredAdvancementDerivedStateProvider | undefined {
  return Object.hasOwn(providers, id) ? providers[id] : undefined;
}

export function hasAdvancementDerivedStateProvider(
  id: string,
  providers: AdvancementDerivedStateProviderRegistry
) {
  return findProvider(id, providers) !== undefined;
}

/**
 * Looks up an advancement-derived-state provider by id in the given registry. The caller
 * supplies the registry, so characters never depends on which providers an app ships.
 */
export function resolveAdvancementDerivedStateProviderFrom(
  id: string,
  providers: AdvancementDerivedStateProviderRegistry
): RegisteredAdvancementDerivedStateProvider {
  const provider = findProvider(id, providers);

  if (!provider) {
    throw new Error(`Unknown advancement-derived-state provider: ${id}`);
  }

  return provider;
}

/**
 * The lookup that the system's advancement provider, resolved in the given registry, builds from
 * the system's compendium (none when the system has no compendium), or `undefined` when the system
 * has no advancement provider or its provider builds no lookup.
 */
export function createAdvancementLookup(
  system: AdvancementDerivedStateSystem,
  providers: AdvancementDerivedStateProviderRegistry
): AdvancementDerivedStateLookup | undefined {
  const providerId = system.advancementDerivedActorState?.provider;

  if (!providerId) {
    return undefined;
  }

  return resolveAdvancementDerivedStateProviderFrom(providerId, providers).createLookup?.(
    system.compendium?.records ?? []
  );
}
