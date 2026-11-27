import type { RuntimeCharacter } from '../characters/types.js';
import type {
  AdvancementDerivedActorStateConfig,
  AdvancementDerivedStateLookup,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView,
  RegisteredAdvancementDerivedStateProvider
} from './types.js';
import { resolveAdvancementDerivedStateProvider } from '#system-modules/advancement-providers/provider-registry.js';

type AdvancementDerivedStateRepository = {
  get(characterId: string): {
    characterId: string;
    advancementState: CompiledCharacterDerivedState['advancementState'];
    document: CompiledCharacterDerivedState['document'];
  } | null;
  upsert(input: {
    characterId: string;
    advancementState: CompiledCharacterDerivedState['advancementState'];
    document: CompiledCharacterDerivedState['document'];
  }): void;
};

type AdvancementDerivedActorStateContract = {
  provider: string;
  configPath: string;
  config: AdvancementDerivedActorStateConfig;
};

type AdvancementDerivedStateSystemLike = {
  id?: string;
  version?: string;
  advancementDerivedActorState?: AdvancementDerivedActorStateContract;
};

export function assertAdvancementDerivedStateLookupConfigured(input: {
  system: AdvancementDerivedStateSystemLike;
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  consumer: string;
}) {
  if (!input.system.advancementDerivedActorState || input.advancementDerivedStateLookup) {
    return;
  }

  const systemLabel =
    input.system.id && input.system.version
      ? `${input.system.id}@${input.system.version}`
      : 'a system';

  throw new Error(
    `advancementDerivedStateLookup is required when ${input.consumer} loads ${systemLabel} with advancement_derived_actor_state enabled`
  );
}

export function createAdvancementDerivedStateService(input: {
  system: AdvancementDerivedStateSystemLike;
  repo: AdvancementDerivedStateRepository;
  providers?: Record<string, RegisteredAdvancementDerivedStateProvider>;
  now?: () => string;
}) {
  const contract = input.system.advancementDerivedActorState;
  const provider = contract
    ? resolveAdvancementDerivedStateProvider(contract.provider, input.providers)
    : null;

  return {
    isEnabled() {
      return !!contract && !!provider;
    },
    get(characterId: string) {
      return input.repo.get(characterId);
    },
    needsRebuild(inputValue: { character: RuntimeCharacter }) {
      if (!contract || !provider) {
        return false;
      }

      const persisted = input.repo.get(inputValue.character.id);

      if (!persisted) {
        return true;
      }

      return (
        persisted.document.providerId !== provider.id ||
        persisted.document.providerVersion !== provider.version ||
        persisted.document.sourceSheetVersion !== inputValue.character.sheetVersion
      );
    },
    compile(inputValue: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      runtimeCollections?: DerivedRuntimeCollectionsView;
      lookup: AdvancementDerivedStateLookup;
    }) {
      if (!contract || !provider) {
        return null;
      }

      const compiled = provider.compile({
        characterId: inputValue.characterId,
        sheetVersion: inputValue.sheetVersion,
        moduleSheet: inputValue.moduleSheet,
        runtimeCollections: inputValue.runtimeCollections,
        config: contract.config,
        lookup: inputValue.lookup
      });

      return {
        ...compiled,
        document: {
          ...compiled.document,
          providerId: provider.id,
          providerVersion: provider.version,
          sourceSheetVersion: inputValue.sheetVersion,
          compiledAt: input.now?.() ?? new Date().toISOString()
        }
      };
    },
    upsert(inputValue: { characterId: string; compiled: CompiledCharacterDerivedState }) {
      input.repo.upsert({
        characterId: inputValue.characterId,
        advancementState: inputValue.compiled.advancementState,
        document: inputValue.compiled.document
      });
    }
  };
}
