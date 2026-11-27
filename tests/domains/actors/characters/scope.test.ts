import { describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import { isCharacterInScope, type ScopeCoordinates } from '#domains/actors/characters/scope.js';

const scope: ScopeCoordinates = {
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
};

describe('isCharacterInScope', () => {
  it('accepts a character with matching campaign and module coordinates', () => {
    expect(isCharacterInScope({ id: 'pc-1', ...scope }, scope)).toBe(true);
  });

  it.each([
    { campaignId: 'campaign-2' },
    { systemModuleId: 'other-module' },
    { systemModuleVersion: '9.9.9' }
  ])('rejects a character when one coordinate differs: %o', (changed) => {
    expect(isCharacterInScope({ id: 'pc-1', ...scope, ...changed }, scope)).toBe(false);
  });

  it('rejects a missing character', () => {
    expect(isCharacterInScope(null, scope)).toBe(false);
    expect(isCharacterInScope(undefined, scope)).toBe(false);
  });
});
