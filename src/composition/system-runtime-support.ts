import { resolveAdvancementDerivedStateProvider } from '#domains/game-system/index.js';

type RuntimeSupportSystem = {
  advancementDerivedActorState?: {
    provider: string;
  };
};

export function createSystemRuntimeSupport(system: RuntimeSupportSystem): {
  advancementDerivedStateLookup?: Record<string, unknown>;
} {
  const providerId = system.advancementDerivedActorState?.provider;

  if (!providerId) {
    return {};
  }

  const provider = resolveAdvancementDerivedStateProvider(providerId);

  return {
    advancementDerivedStateLookup: provider.createDefaultLookup?.()
  };
}
