import type { RuntimeCharacter } from '../characters/types.js';
import type {
  AdvancementDerivedActorStateContract,
  AdvancementDerivedStateSystem
} from '../ports.js';
import type {
  CharacterDerivedStateRecord,
  CharacterDerivedStateRepository
} from './character-derived-state-repository.js';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProviderRegistry,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView,
  RegisteredAdvancementDerivedStateProvider
} from './types.js';
import { resolveAdvancementDerivedStateProviderFrom } from './provider-registry.js';

export function assertAdvancementDerivedStateLookupConfigured(input: {
  system: AdvancementDerivedStateSystem;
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

/**
 * What `AdvancementDerivedStateService` needs: the pinned system module, the repository it keeps
 * compiled state in, the provider registry it resolves the module's provider in, and optionally a
 * clock for `compiledAt`.
 */
export type AdvancementDerivedStateServiceDeps = {
  system: AdvancementDerivedStateSystem;
  repo: CharacterDerivedStateRepository;
  providers: AdvancementDerivedStateProviderRegistry;
  now?: () => string;
};

/** One character's sheet, as `AdvancementDerivedStateService.compile` reads it. */
export type CompileCharacterDerivedStateInput = {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  lookup: AdvancementDerivedStateLookup;
};

/**
 * Compiles characters' advancement into derived state with the provider the system module names,
 * and keeps the compiled state. Without the `advancement_derived_actor_state` capability it is
 * disabled: nothing needs a rebuild and nothing compiles.
 */
export class AdvancementDerivedStateService {
  private readonly contract: AdvancementDerivedActorStateContract | undefined;
  private readonly provider: RegisteredAdvancementDerivedStateProvider | null;

  constructor(private readonly deps: AdvancementDerivedStateServiceDeps) {
    this.contract = deps.system.advancementDerivedActorState;
    this.provider = this.contract
      ? resolveAdvancementDerivedStateProviderFrom(this.contract.provider, deps.providers)
      : null;
  }

  isEnabled(): boolean {
    return !!this.contract && !!this.provider;
  }

  get(characterId: string): CharacterDerivedStateRecord | null {
    return this.deps.repo.get(characterId);
  }

  /**
   * Whether the stored state is missing, or was compiled by another provider, another provider
   * version, or from another sheet version.
   */
  needsRebuild(input: { character: RuntimeCharacter }): boolean {
    const provider = this.provider;

    if (!this.contract || !provider) {
      return false;
    }

    const persisted = this.deps.repo.get(input.character.id);

    if (!persisted) {
      return true;
    }

    return (
      persisted.document.providerId !== provider.id ||
      persisted.document.providerVersion !== provider.version ||
      persisted.document.sourceSheetVersion !== input.character.sheetVersion
    );
  }

  compile(input: CompileCharacterDerivedStateInput): CompiledCharacterDerivedState | null {
    const contract = this.contract;
    const provider = this.provider;

    if (!contract || !provider) {
      return null;
    }

    const compiled = provider.compile({
      characterId: input.characterId,
      sheetVersion: input.sheetVersion,
      moduleSheet: input.moduleSheet,
      runtimeCollections: input.runtimeCollections,
      config: contract.config,
      lookup: input.lookup
    });

    return {
      ...compiled,
      document: {
        ...compiled.document,
        providerId: provider.id,
        providerVersion: provider.version,
        sourceSheetVersion: input.sheetVersion,
        compiledAt: this.deps.now?.() ?? new Date().toISOString()
      }
    };
  }

  upsert(input: { characterId: string; compiled: CompiledCharacterDerivedState }): void {
    this.deps.repo.upsert({
      characterId: input.characterId,
      advancementState: input.compiled.advancementState,
      document: input.compiled.document
    });
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createAdvancementDerivedStateService(
  deps: AdvancementDerivedStateServiceDeps
): AdvancementDerivedStateService {
  return new AdvancementDerivedStateService(deps);
}
