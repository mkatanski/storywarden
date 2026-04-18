import { describe, expect, it } from 'vitest';
import { getPointer, setPointer } from '../../src/characters/json-pointer.js';

describe('json-pointer helpers', () => {
  it('reads and writes nested values using JSON Pointer paths', () => {
    const sheet = {
      identity: { name: 'Nim' },
      narrative: { origin: 'Road camp' }
    };

    expect(getPointer(sheet, '/identity/name')).toBe('Nim');

    const next = setPointer(sheet, '/mechanics/core/focus', 'awareness');

    expect(getPointer(next, '/mechanics/core/focus')).toBe('awareness');
    expect(sheet).not.toBe(next);
  });

  it('rejects dangerous segments and ignores inherited properties', () => {
    expect(() => getPointer({}, '/__proto__/polluted')).toThrowError(
      /Dangerous JSON Pointer segment/i
    );
    expect(() => setPointer({}, '/constructor/prototype/polluted', true)).toThrowError(
      /Dangerous JSON Pointer segment/i
    );

    const inherited = Object.create({
      identity: { name: 'Inherited' }
    }) as Record<string, unknown>;

    expect(getPointer(inherited, '/identity/name')).toBeUndefined();

    const next = setPointer(inherited, '/identity/name', 'Nim');

    expect(getPointer(next, '/identity/name')).toBe('Nim');
    expect(Object.hasOwn(next, 'identity')).toBe(true);
  });
});
