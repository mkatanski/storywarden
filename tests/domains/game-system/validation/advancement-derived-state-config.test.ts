import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAdvancementDerivedActorStateConfig } from '#domains/game-system/validation/advancement-derived-state-config.js';

function writeConfig(contents: string) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'derived-config-'));
  const file = path.join(root, 'advancement-derived-state.yaml');

  mkdirSync(root, { recursive: true });
  writeFileSync(file, contents, 'utf8');

  return file;
}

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
