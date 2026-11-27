import {
  type AdvancementDerivedStateProviderRegistry,
  resolveAdvancementDerivedStateProviderFrom
} from '#domains/actors/index.js';

type RuntimeSupportSystem = {
  advancementDerivedActorState?: {
    provider: string;
  };
};

/** The default advancement lookup of the system's provider, taken from the given registry. */
export function createSystemRuntimeSupport(
  system: RuntimeSupportSystem,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): {
  advancementDerivedStateLookup?: Record<string, unknown>;
} {
  const providerId = system.advancementDerivedActorState?.provider;

  if (!providerId) {
    return {};
  }

  const provider = resolveAdvancementDerivedStateProviderFrom(providerId, advancementProviders);

  return {
    advancementDerivedStateLookup: provider.createDefaultLookup?.()
  };
}
