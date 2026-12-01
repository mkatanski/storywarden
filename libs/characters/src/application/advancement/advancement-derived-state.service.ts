import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { RuntimeCharacter } from '../../domain/character.types';
import type { CharacterDerivedStateRecord } from '../../domain/advancement.types';
import { displayNameOf } from '../../domain/character-summary';
import { DerivedStateCompileError } from '../../domain/derived-state-compile.error';
import { EncounterEntityDerivedCacheError } from '../../domain/encounter-entity-derived-cache.error';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import { InvalidAdvancementLookupError } from '../../domain/invalid-advancement-lookup.error';
import type { OwnedCollectionRules } from '../../domain/owned-collection-rules';
import type {
  AdvancementDerivedStateCompileInput,
  AdvancementDerivedStateLookup,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView,
  RegisteredAdvancementDerivedStateProvider
} from '../ports/advancement-providers.port';
import type {
  AdvancementDerivedActorStateContract,
  AdvancementDerivedStateSystem
} from '../ports/characters-system-source.port';
import { AdvancementProviders } from '../ports/advancement-providers.port';
import { CharacterDerivedStateRepository } from '../ports/character-derived-state.repository';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { resolveAdvancementDerivedStateProviderFrom } from './provider-registry';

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

/** One character's sheet, as `AdvancementDerivedStateService.compile` reads it. */
export type CompileCharacterDerivedStateInput = {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  lookup: AdvancementDerivedStateLookup;
};

/** An encounter entity, as `encounterEntityDerivedCache` reads it. */
export type EncounterEntityDerivedCacheSubject = Pick<
  InstantiatedEncounterEntity,
  'id' | 'displayName' | 'blueprintRef' | 'moduleState'
>;

/** The pinned module's advancement capability and the provider it names. */
type ActiveProvider = {
  contract: AdvancementDerivedActorStateContract;
  provider: RegisteredAdvancementDerivedStateProvider;
};

/**
 * Compiles characters' advancement into derived state with the provider the campaign's pinned
 * module names, and keeps the compiled state; it also reads that provider's rules for a
 * character's owned collection, and the derived cache it computes for an encounter entity. For a
 * module without the `advancement_derived_actor_state` capability it is disabled: nothing needs a
 * rebuild, nothing compiles, no rules apply and no entity has a derived cache.
 */
@Injectable()
export class AdvancementDerivedStateService {
  constructor(
    private readonly repo: CharacterDerivedStateRepository,
    private readonly providers: AdvancementProviders,
    private readonly systems: CharactersSystemSource
  ) {}

  isEnabled(campaign: CampaignContext): boolean {
    return this.activeProvider(campaign) !== null;
  }

  get(characterId: string): CharacterDerivedStateRecord | null {
    return this.repo.get(characterId);
  }

  /**
   * Whether the stored state is missing, or was compiled by another provider, another provider
   * version, or from another sheet version.
   */
  needsRebuild(campaign: CampaignContext, input: { character: RuntimeCharacter }): boolean {
    const active = this.activeProvider(campaign);

    if (!active) {
      return false;
    }

    const persisted = this.repo.get(input.character.id);

    if (!persisted) {
      return true;
    }

    return (
      persisted.document.providerId !== active.provider.id ||
      persisted.document.providerVersion !== active.provider.version ||
      persisted.document.sourceSheetVersion !== input.character.sheetVersion
    );
  }

  /**
   * The character's derived state compiled by the module's provider; `null` when the module has
   * none. A provider that fails fails with `DerivedStateCompileError`, which names the character;
   * a lookup of the wrong shape fails with `InvalidAdvancementLookupError`.
   */
  compile(
    campaign: CampaignContext,
    input: CompileCharacterDerivedStateInput
  ): CompiledCharacterDerivedState | null {
    const active = this.activeProvider(campaign);

    if (!active) {
      return null;
    }

    const { contract, provider } = active;
    const compiled = this.compileWith(campaign, provider, {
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
        compiledAt: new Date().toISOString()
      }
    };
  }

  /**
   * The rules the module's provider sets for the character's owned collection, read from
   * `moduleSheet`; `null` when the module has no provider or its provider sets none. A provider
   * that cannot read the sheet fails with `DerivedStateCompileError`, as its compile would.
   */
  ownedCollectionRules(
    campaign: CampaignContext,
    input: {
      characterId: string;
      moduleSheet: Record<string, unknown>;
      lookup: AdvancementDerivedStateLookup | undefined;
    }
  ): OwnedCollectionRules | null {
    const active = this.activeProvider(campaign);
    const rulesOf = active?.provider.ownedCollectionRules;

    if (!active || !rulesOf) {
      return null;
    }

    const { lookup } = input;

    if (!lookup) {
      throw new Error(
        `advancementDerivedStateLookup is required for the owned-collection rules of advancement provider ${active.provider.id}`
      );
    }

    return this.withCharacterFailure(campaign, active.provider, input, () =>
      rulesOf({ moduleSheet: input.moduleSheet, config: active.contract.config, lookup })
    );
  }

  /**
   * The derived cache the module's provider computes for the encounter entity from its module
   * state; `null` when the module has no provider or its provider computes none for entities. A
   * provider that fails fails with `EncounterEntityDerivedCacheError`, which names the entity; a
   * lookup of the wrong shape fails with `InvalidAdvancementLookupError`.
   */
  encounterEntityDerivedCache(
    campaign: CampaignContext,
    input: {
      entity: EncounterEntityDerivedCacheSubject;
      lookup: AdvancementDerivedStateLookup | undefined;
    }
  ): Record<string, unknown> | null {
    const provider = this.activeProvider(campaign)?.provider;
    const cacheOf = provider?.encounterEntityDerivedCache;

    if (!provider || !cacheOf) {
      return null;
    }

    const { entity, lookup } = input;

    if (!lookup) {
      throw new Error(
        `advancementDerivedStateLookup is required for the encounter entity derived cache of advancement provider ${provider.id}`
      );
    }

    try {
      return cacheOf({
        blueprintRef: entity.blueprintRef,
        moduleState: entity.moduleState,
        lookup
      });
    } catch (error) {
      if (error instanceof InvalidAdvancementLookupError) {
        throw error;
      }

      throw new EncounterEntityDerivedCacheError(
        {
          entityId: entity.id,
          displayName: entity.displayName,
          blueprintRef: entity.blueprintRef,
          providerId: provider.id,
          providerVersion: provider.version
        },
        error
      );
    }
  }

  upsert(input: { characterId: string; compiled: CompiledCharacterDerivedState }): void {
    this.repo.upsert({
      characterId: input.characterId,
      advancementState: input.compiled.advancementState,
      document: input.compiled.document
    });
  }

  /**
   * The provider's compile, whose failure names the character it could not compile. Anything the
   * provider's own `compile` throws counts as that character's failure, a bug in the provider
   * included; a lookup of the wrong shape is the app's wiring, and passes through unwrapped.
   */
  private compileWith(
    campaign: CampaignContext,
    provider: RegisteredAdvancementDerivedStateProvider,
    input: AdvancementDerivedStateCompileInput<AdvancementDerivedStateLookup>
  ): CompiledCharacterDerivedState {
    return this.withCharacterFailure(campaign, provider, input, () => provider.compile(input));
  }

  /**
   * Runs `work` with the provider on one character's sheet, so its failure names the character as
   * `DerivedStateCompileError`; a lookup of the wrong shape passes through unwrapped.
   */
  private withCharacterFailure<T>(
    campaign: CampaignContext,
    provider: RegisteredAdvancementDerivedStateProvider,
    input: { characterId: string; moduleSheet: Record<string, unknown> },
    work: () => T
  ): T {
    try {
      return work();
    } catch (error) {
      if (error instanceof InvalidAdvancementLookupError) {
        throw error;
      }

      const { mappings } = this.systems.get(campaign.system).character;

      throw new DerivedStateCompileError(
        {
          characterId: input.characterId,
          characterName: displayNameOf(
            { id: input.characterId, moduleSheet: input.moduleSheet },
            mappings.displayName
          ),
          providerId: provider.id,
          providerVersion: provider.version
        },
        error
      );
    }
  }

  /** `null` when the campaign's pinned module has no advancement capability. */
  private activeProvider(campaign: CampaignContext): ActiveProvider | null {
    const contract = this.systems.get(campaign.system).advancementDerivedActorState;

    return contract
      ? {
          contract,
          provider: resolveAdvancementDerivedStateProviderFrom(
            contract.provider,
            this.providers.registry
          )
        }
      : null;
  }
}
