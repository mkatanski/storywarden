import type { AdvancementDerivedStateProviderRegistry } from './characters.ports';

/**
 * The advancement-derived-state providers the runtime resolves a module's provider in. Provider
 * code is system-specific: game-systems registers the built-in providers and implements this port,
 * and characters, which game-systems imports, owns it.
 */
export abstract class AdvancementProviders {
  abstract readonly registry: AdvancementDerivedStateProviderRegistry;
}
