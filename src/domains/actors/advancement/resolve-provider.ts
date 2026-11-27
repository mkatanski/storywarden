import type { RegisteredAdvancementDerivedStateProvider } from './types.js';

/**
 * Looks up an advancement-derived-state provider by id in the given provider map. The caller
 * supplies the map, so the actors domain never depends on which providers a system ships.
 */
export function resolveAdvancementDerivedStateProviderFrom(
  id: string,
  providers: Partial<Record<string, RegisteredAdvancementDerivedStateProvider>>
): RegisteredAdvancementDerivedStateProvider {
  const provider = providers[id];

  if (!provider) {
    throw new Error(`Unknown advancement-derived-state provider: ${id}`);
  }

  return provider;
}
