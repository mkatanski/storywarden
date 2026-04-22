import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAdvancementDerivedActorStateConfig } from '../../src/advancement-derived-state/config-loader.js';
import type {
  AdvancementDerivedStateProvider,
  CompiledCharacterDerivedState
} from '../../src/advancement-derived-state/types.js';

describe('loadAdvancementDerivedActorStateConfig', () => {
  it('loads lookup-role-based provider config', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'derived-config-'));
    const file = path.join(root, 'advancement-derived-state.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  subclassOptionSource: optional',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    expect(loadAdvancementDerivedActorStateConfig(file)).toEqual({
      canonicalAdvancementPath: '/mechanics/advancement',
      lookupRoles: {
        classTrackSource: 'required',
        subclassOptionSource: 'optional',
        breakpointResolution: 'required',
        progressionScaling: 'required',
        grantedFeatureResolution: 'required'
      },
      compatibility: {
        derivedCacheLayout: 'dnd5e_srd_v1'
      }
    });
  });

  it('exports the shared provider contract shape', () => {
    const provider: AdvancementDerivedStateProvider = {
      id: 'dnd5e_srd_v1',
      version: '1',
      compile(input) {
        const compiled: CompiledCharacterDerivedState = {
          advancementState: { tracks: [] },
          providerAdvancementView: { tracks: [] },
          document: {
            providerId: 'dnd5e_srd_v1',
            providerVersion: '1',
            sourceSheetVersion: input.sheetVersion,
            compiledAt: '2026-04-20T12:00:00.000Z',
            outputs: []
          },
          derivedCacheView: {}
        };

        expect(input.config.compatibility.derivedCacheLayout).toBe('dnd5e_srd_v1');
        expect(input.characterId).toBe('pc_1');

        return compiled;
      }
    };

    const compiled = provider.compile({
      characterId: 'pc_1',
      sheetVersion: 2,
      moduleSheet: {},
      config: {
        canonicalAdvancementPath: '/mechanics/advancement',
        lookupRoles: {},
        compatibility: {
          derivedCacheLayout: 'dnd5e_srd_v1'
        }
      },
      lookup: {}
    });

    expect(compiled).toEqual({
      advancementState: { tracks: [] },
      providerAdvancementView: { tracks: [] },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: []
      },
      derivedCacheView: {}
    });
  });
});
