import { dnd5eSrdV1Provider } from './providers/dnd5e-srd-v1.js';
import type { AdvancementDerivedStateProvider } from './types.js';

const builtInProviders: Partial<Record<string, AdvancementDerivedStateProvider>> = {
  [dnd5eSrdV1Provider.id]: dnd5eSrdV1Provider
};

export function hasAdvancementDerivedStateProvider(
  id: string,
  overrides?: Record<string, AdvancementDerivedStateProvider>
) {
  return !!(overrides?.[id] ?? builtInProviders[id]);
}

export function resolveAdvancementDerivedStateProvider(
  id: string,
  overrides?: Record<string, AdvancementDerivedStateProvider>
) {
  const provider = overrides?.[id] ?? builtInProviders[id];

  if (!provider) {
    throw new Error(`Unknown advancement-derived-state provider: ${id}`);
  }

  return provider;
}
