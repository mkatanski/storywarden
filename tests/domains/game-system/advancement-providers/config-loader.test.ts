import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadAdvancementDerivedActorStateConfig } from '#domains/game-system/advancement-providers/config-loader.js';
import { withLookupCheck } from '#domains/game-system/advancement-providers/provider-registry.js';
import type {
  AdvancementDerivedStateProvider,
  CompiledCharacterDerivedState
} from '#domains/actors/advancement/types.js';

function writeConfig(contents: string) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'derived-config-'));
  const file = path.join(root, 'advancement-derived-state.yaml');

  mkdirSync(root, { recursive: true });
  writeFileSync(file, contents, 'utf8');

  return file;
}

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

describe('loadAdvancementDerivedActorStateConfig', () => {
  it('loads the canonical advancement path', () => {
    expect(
      loadAdvancementDerivedActorStateConfig(
        writeConfig('canonicalAdvancementPath: /mechanics/advancement')
      )
    ).toEqual({
      canonicalAdvancementPath: '/mechanics/advancement'
    });
  });

  it('rejects the removed lookupRoles and compatibility keys', () => {
    expect(() =>
      loadAdvancementDerivedActorStateConfig(
        writeConfig(
          [
            'canonicalAdvancementPath: /mechanics/advancement',
            'lookupRoles: {}',
            'compatibility:',
            '  derivedCacheLayout: dnd5e_srd_v1'
          ].join('\n')
        )
      )
    ).toThrow(/unrecognized_keys[\s\S]*"lookupRoles"[\s\S]*"compatibility"/);
  });
});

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
