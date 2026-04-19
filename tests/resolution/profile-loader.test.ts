import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadResolutionProfiles } from '../../src/resolution/profile-loader.js';

describe('loadResolutionProfiles', () => {
  it('parses check, attack, and contest profiles', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'resolution-profiles-'));
    const file = path.join(root, 'profiles.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'profiles:',
        '  - id: stealth',
        '    kind: check',
        '    modifier:',
        '      terms:',
        '        - label: Stealth total',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /checks/stealth/total',
        '  - id: longsword_attack',
        '    kind: attack',
        '    modifier:',
        '      terms:',
        '        - label: Hit bonus',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /attacks/longsword/hit_bonus',
        '    target:',
        '      label: Armor Class',
        '      targetKind: armor_class',
        '      source: derived_cache',
        '      scope: opponent',
        '      path: /defense/armor_class',
        '  - id: grapple_contest',
        '    kind: contest',
        '    actorModifier:',
        '      terms:',
        '        - label: Athletics total',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /checks/athletics/total',
        '    opponentModifier:',
        '      terms:',
        '        - label: Acrobatics total',
        '          source: derived_cache',
        '          scope: opponent',
        '          path: /checks/acrobatics/total',
        '    ties: opponent_wins'
      ].join('\n'),
      'utf8'
    );

    expect(loadResolutionProfiles(file)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'stealth', kind: 'check' }),
        expect.objectContaining({ id: 'longsword_attack', kind: 'attack' }),
        expect.objectContaining({
          id: 'grapple_contest',
          kind: 'contest',
          ties: 'opponent_wins'
        })
      ])
    );
  });

  it('rejects duplicate profile ids', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'resolution-profiles-'));
    const file = path.join(root, 'profiles.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'profiles:',
        '  - id: stealth',
        '    kind: check',
        '    modifier:',
        '      terms:',
        '        - label: Stealth total',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /checks/stealth/total',
        '  - id: stealth',
        '    kind: save',
        '    modifier:',
        '      terms:',
        '        - label: Dexterity save',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /saves/dex/total'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadResolutionProfiles(file)).toThrowError(
      /Duplicate resolution profile id/i
    );
  });

  it('rejects paths without a leading slash', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'resolution-profiles-'));
    const file = path.join(root, 'profiles.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'profiles:',
        '  - id: stealth',
        '    kind: check',
        '    modifier:',
        '      terms:',
        '        - label: Stealth total',
        '          source: derived_cache',
        '          scope: actor',
        '          path: checks/stealth/total'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadResolutionProfiles(file)).toThrowError(/Invalid JSON Pointer/i);
  });

  it('rejects unsafe pointer segments', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'resolution-profiles-'));
    const file = path.join(root, 'profiles.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'profiles:',
        '  - id: stealth',
        '    kind: check',
        '    modifier:',
        '      terms:',
        '        - label: Stealth total',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /checks/__proto__/total'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadResolutionProfiles(file)).toThrowError(
      /Dangerous JSON Pointer segment/i
    );
  });
});
