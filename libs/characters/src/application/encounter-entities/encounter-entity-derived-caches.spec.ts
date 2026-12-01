import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { withLookupCheck } from '../advancement/provider-registry';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  CompiledCharacterDerivedState,
  RegisteredAdvancementDerivedStateProvider
} from '../ports/advancement-providers.port';
import { CharacterDerivedStateRepository } from '../ports/character-derived-state.repository';
import type { CharacterDerivedStateRecord } from '../../domain/advancement.types';
import { EncounterEntityDerivedCacheError } from '../../domain/encounter-entity-derived-cache.error';
import { InvalidAdvancementLookupError } from '../../domain/invalid-advancement-lookup.error';
import { charactersCampaign } from '../../testing/characters-contexts';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '../../testing/characters-systems';
import { EncounterEntityDerivedCaches } from './encounter-entity-derived-caches';

const armorLookupSchema = z.object({ armorBonus: z.int() });

/** A provider that compiles characters only. */
const characterProvider: AdvancementDerivedStateProvider<z.infer<typeof armorLookupSchema>> = {
  id: 'creature_provider',
  version: '2',
  lookupSchema: armorLookupSchema,
  compile(): CompiledCharacterDerivedState {
    throw new Error('The entity caches compile no character.');
  }
};

/** The same provider, which also reads a creature's Armor Class and adds the lookup's bonus. */
const creatureProvider: AdvancementDerivedStateProvider<z.infer<typeof armorLookupSchema>> = {
  ...characterProvider,
  encounterEntityDerivedCache({ blueprintRef, moduleState, lookup }) {
    if (blueprintRef.kind !== 'creature') {
      return {};
    }

    const { armorClass } = z.object({ armorClass: z.int() }).parse(moduleState);

    return { defense: { armorClass: armorClass + lookup.armorBonus } };
  }
};

/** The entity caches read no character's derived state. */
class NoDerivedStates extends CharacterDerivedStateRepository {
  override upsert(): void {
    throw new Error('The entity caches store nothing.');
  }

  override get(): CharacterDerivedStateRecord | null {
    throw new Error('The entity caches read no character.');
  }
}

const campaign = charactersCampaign('campaign-1', {
  system: { systemModuleId: 'creature-system', systemModuleVersion: '1.0.0' }
});

const wolf = {
  id: 'wolf_1',
  displayName: 'Hungry Wolf',
  blueprintRef: { kind: 'creature', id: 'wolf' },
  moduleState: { armorClass: 12 }
};

/**
 * The entity caches of `campaign`, whose module names `provider` (none when it is undefined), with
 * `lookup` as the lookup the rules lookups serve.
 */
function cachesOver(
  provider: RegisteredAdvancementDerivedStateProvider | undefined,
  lookup?: AdvancementDerivedStateLookup
) {
  const system = charactersSystem({
    id: 'creature-system',
    version: '1.0.0',
    ...(provider
      ? {
          advancementDerivedActorState: {
            provider: provider.id,
            configPath: 'capabilities/advancement-derived-state.yaml',
            config: { canonicalAdvancementPath: '/mechanics/advancement' }
          }
        }
      : {})
  });

  return new EncounterEntityDerivedCaches(
    new AdvancementDerivedStateService(
      new NoDerivedStates(),
      new StaticAdvancementProviders(provider ? { [provider.id]: provider } : {}),
      new StaticCharactersSystemSource(system)
    ),
    new StaticCharacterRulesLookups(lookup ? { advancementDerivedStateLookup: lookup } : {})
  );
}

describe('EncounterEntityDerivedCaches', () => {
  it("gives an entity the derived cache its module's provider computes from its module state", () => {
    const caches = cachesOver(withLookupCheck(creatureProvider), { armorBonus: 1 });

    expect(caches.of(campaign, wolf)).toEqual({ defense: { armorClass: 13 } });
    expect(
      caches.of(campaign, { ...wolf, blueprintRef: { kind: 'trap', id: 'pit' }, moduleState: {} })
    ).toEqual({});
  });

  it('gives an empty cache in a module without a provider, or whose provider computes none for entities', () => {
    expect(cachesOver(undefined).of(campaign, wolf)).toEqual({});
    expect(
      cachesOver(withLookupCheck(characterProvider), { armorBonus: 1 }).of(campaign, wolf)
    ).toEqual({});
  });

  it('names the entity, its blueprint and the provider when the provider cannot compute its cache', () => {
    const caches = cachesOver(withLookupCheck(creatureProvider), { armorBonus: 1 });
    const read = () => caches.of(campaign, { ...wolf, moduleState: { hitPoints: 11 } });

    expect(read).toThrow(EncounterEntityDerivedCacheError);
    expect(read).toThrow(
      /^Advancement provider creature_provider cannot compute the derived cache of encounter entity "Hungry Wolf" \(wolf_1, creature wolf\): [\s\S]*armorClass/
    );
    expect(read).toThrow(
      expect.objectContaining({
        failure: {
          entityId: 'wolf_1',
          displayName: 'Hungry Wolf',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          providerId: 'creature_provider',
          providerVersion: '2'
        },
        cause: expect.any(Error)
      })
    );
  });

  it("fails on a lookup of the wrong shape, or none, which is the app's wiring and not the entity's", () => {
    const provider = withLookupCheck(creatureProvider);

    expect(() => cachesOver(provider, {}).of(campaign, wolf)).toThrow(
      InvalidAdvancementLookupError
    );
    expect(() => cachesOver(provider).of(campaign, wolf)).toThrow(
      'advancementDerivedStateLookup is required for the encounter entity derived cache of advancement provider creature_provider'
    );
  });
});
