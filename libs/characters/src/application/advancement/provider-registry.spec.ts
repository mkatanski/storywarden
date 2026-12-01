import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createAdvancementLookup,
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from './provider-registry';
import { defined } from '@storywarden/shared/testing';
import { InvalidAdvancementLookupError } from '../../domain/invalid-advancement-lookup.error';
import { NO_OWNED_COLLECTION_RULES } from '../../domain/owned-collection-rules';
import type {
  AdvancementDerivedStateProvider,
  CompiledCharacterDerivedState
} from '../ports/advancement-providers.port';

const scaleLookupSchema = z.object({ proficiencyBonus: z.number().int() });

const scaleProvider: AdvancementDerivedStateProvider<z.infer<typeof scaleLookupSchema>> = {
  id: 'scale_provider',
  version: '1',
  lookupSchema: scaleLookupSchema,
  compile(input) {
    const compiled: CompiledCharacterDerivedState = {
      advancementState: { tracks: [] },
      providerAdvancementView: { tracks: [] },
      document: {
        providerId: 'scale_provider',
        providerVersion: '1',
        sourceSheetVersion: input.sheetVersion,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [
          { kind: 'numeric_value', id: 'proficiency_bonus', value: input.lookup.proficiencyBonus }
        ]
      },
      derivedCacheView: {}
    };

    return compiled;
  }
};

const compileInput = {
  characterId: 'pc_1',
  sheetVersion: 2,
  moduleSheet: {},
  config: { canonicalAdvancementPath: '/mechanics/advancement' }
};

describe('advancement-derived-state provider contract', () => {
  it('passes a provider its own typed lookup', () => {
    const compiled = scaleProvider.compile({ ...compileInput, lookup: { proficiencyBonus: 3 } });

    expect(compiled.document.outputs).toEqual([
      { kind: 'numeric_value', id: 'proficiency_bonus', value: 3 }
    ]);
  });

  it('checks the lookup once the provider is registered with its lookup type erased', () => {
    const registered = withLookupCheck(scaleProvider);

    expect(
      registered.compile({ ...compileInput, lookup: { proficiencyBonus: 2 } }).document.outputs
    ).toEqual([{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]);
    expect(() => registered.compile({ ...compileInput, lookup: {} })).toThrow(
      /Invalid lookup for advancement-derived-state provider scale_provider:[\s\S]*proficiencyBonus/
    );
    expect(() => registered.compile({ ...compileInput, lookup: {} })).toThrow(
      InvalidAdvancementLookupError
    );
  });

  it("checks the lookup of a provider's owned-collection rules, and registers none for a provider without them", () => {
    const registered = withLookupCheck({
      ...scaleProvider,
      ownedCollectionRules: ({ lookup }) => ({
        ...NO_OWNED_COLLECTION_RULES,
        describePreparation: () => [`bonus ${String(lookup.proficiencyBonus)}`]
      })
    });
    const rulesOf = defined(registered.ownedCollectionRules, 'registered rules');
    const rulesInput = { moduleSheet: {}, config: compileInput.config };

    expect(
      rulesOf({ ...rulesInput, lookup: { proficiencyBonus: 2 } }).describePreparation([])
    ).toEqual(['bonus 2']);
    expect(() => rulesOf({ ...rulesInput, lookup: {} })).toThrow(InvalidAdvancementLookupError);
    expect(withLookupCheck(scaleProvider)).not.toHaveProperty('ownedCollectionRules');
  });

  it("checks the lookup of a provider's derived cache for encounter entities, and registers none for a provider without one", () => {
    const registered = withLookupCheck({
      ...scaleProvider,
      encounterEntityDerivedCache: ({ lookup }) => ({
        progression: { proficiencyBonus: lookup.proficiencyBonus }
      })
    });
    const cacheOf = defined(registered.encounterEntityDerivedCache, 'registered entity cache');
    const entityInput = { blueprintRef: { kind: 'creature', id: 'wolf' }, moduleState: {} };

    expect(cacheOf({ ...entityInput, lookup: { proficiencyBonus: 2 } })).toEqual({
      progression: { proficiencyBonus: 2 }
    });
    expect(() => cacheOf({ ...entityInput, lookup: {} })).toThrow(InvalidAdvancementLookupError);
    expect(withLookupCheck(scaleProvider)).not.toHaveProperty('encounterEntityDerivedCache');
  });
});

describe('advancement-derived-state provider registry', () => {
  const registry = { [scaleProvider.id]: withLookupCheck(scaleProvider) };

  it('knows and resolves only the providers the given registry has', () => {
    expect(hasAdvancementDerivedStateProvider('scale_provider', registry)).toBe(true);
    expect(hasAdvancementDerivedStateProvider('srd5e_v1', registry)).toBe(false);
    expect(resolveAdvancementDerivedStateProviderFrom('scale_provider', registry)).toBe(
      registry.scale_provider
    );
    expect(() => resolveAdvancementDerivedStateProviderFrom('srd5e_v1', registry)).toThrow(
      'Unknown advancement-derived-state provider: srd5e_v1'
    );
  });

  it('ignores what the registry inherits, such as constructor', () => {
    expect(hasAdvancementDerivedStateProvider('constructor', registry)).toBe(false);
    expect(hasAdvancementDerivedStateProvider('toString', {})).toBe(false);
    expect(() => resolveAdvancementDerivedStateProviderFrom('constructor', registry)).toThrow(
      'Unknown advancement-derived-state provider: constructor'
    );
  });
});

describe('createAdvancementLookup', () => {
  const contract = (provider: string) => ({
    advancementDerivedActorState: {
      provider,
      configPath: 'advancement.yaml',
      config: { canonicalAdvancementPath: '/mechanics/advancement' }
    }
  });
  const scale = {
    kind: 'scale',
    id: 'proficiency_bonus',
    name: 'Proficiency Bonus',
    relationships: [],
    data: { value: 2 }
  };
  // Builds its lookup from the proficiency bonus record of the compendium it is given.
  const withLookup = withLookupCheck({
    ...scaleProvider,
    createLookup: (compendium) => {
      const record = compendium.find((entry) => entry.id === 'proficiency_bonus');

      return { proficiencyBonus: z.object({ value: z.number() }).parse(record?.data).value };
    }
  });

  it("gives the lookup the system's provider builds from the system's compendium", () => {
    expect(
      createAdvancementLookup(
        { ...contract('scale_provider'), compendium: { records: [scale] } },
        { scale_provider: withLookup }
      )
    ).toEqual({ proficiencyBonus: 2 });
  });

  it('builds the lookup from no records for a system without a compendium', () => {
    const empty = withLookupCheck({
      ...scaleProvider,
      createLookup: (compendium) => ({ proficiencyBonus: compendium.length })
    });

    expect(createAdvancementLookup(contract('scale_provider'), { scale_provider: empty })).toEqual({
      proficiencyBonus: 0
    });
  });

  it('gives none without an advancement capability or a provider lookup', () => {
    const registry = { scale_provider: withLookupCheck(scaleProvider) };

    expect(createAdvancementLookup({}, registry)).toBeUndefined();
    expect(createAdvancementLookup(contract('scale_provider'), registry)).toBeUndefined();
  });

  it('fails for a provider the registry lacks', () => {
    expect(() => createAdvancementLookup(contract('srd5e_v1'), {})).toThrow(
      'Unknown advancement-derived-state provider: srd5e_v1'
    );
  });
});
