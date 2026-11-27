import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createDefaultAdvancementLookup,
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from '#domains/actors/advancement/provider-registry.js';
import type {
  AdvancementDerivedStateProvider,
  CompiledCharacterDerivedState
} from '#domains/actors/ports.js';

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
  });
});

describe('advancement-derived-state provider registry', () => {
  const registry = { [scaleProvider.id]: withLookupCheck(scaleProvider) };

  it('knows and resolves only the providers the given registry has', () => {
    expect(hasAdvancementDerivedStateProvider('scale_provider', registry)).toBe(true);
    expect(hasAdvancementDerivedStateProvider('dnd5e_srd_v1', registry)).toBe(false);
    expect(resolveAdvancementDerivedStateProviderFrom('scale_provider', registry)).toBe(
      registry.scale_provider
    );
    expect(() => resolveAdvancementDerivedStateProviderFrom('dnd5e_srd_v1', registry)).toThrow(
      'Unknown advancement-derived-state provider: dnd5e_srd_v1'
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

describe('createDefaultAdvancementLookup', () => {
  const contract = (provider: string) => ({
    advancementDerivedActorState: {
      provider,
      configPath: 'advancement.yaml',
      config: { canonicalAdvancementPath: '/mechanics/advancement' }
    }
  });
  const withDefault = withLookupCheck({
    ...scaleProvider,
    createDefaultLookup: () => ({ proficiencyBonus: 2 })
  });

  it("gives the default lookup of the system's provider", () => {
    expect(
      createDefaultAdvancementLookup(contract('scale_provider'), { scale_provider: withDefault })
    ).toEqual({ proficiencyBonus: 2 });
  });

  it('gives none without an advancement capability or a provider default', () => {
    const registry = { scale_provider: withLookupCheck(scaleProvider) };

    expect(createDefaultAdvancementLookup({}, registry)).toBeUndefined();
    expect(createDefaultAdvancementLookup(contract('scale_provider'), registry)).toBeUndefined();
  });

  it('fails for a provider the registry lacks', () => {
    expect(() => createDefaultAdvancementLookup(contract('dnd5e_srd_v1'), {})).toThrow(
      'Unknown advancement-derived-state provider: dnd5e_srd_v1'
    );
  });
});
