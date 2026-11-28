import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { RuntimeSubject } from './runtime-subject';

describe('RuntimeSubject', () => {
  it('names a subject as kind:id, and tells a character apart', () => {
    const character = RuntimeSubject.of({ kind: 'character', id: 'pc_1' });
    const entity = RuntimeSubject.of({ kind: 'encounter_entity', id: 'wolf_1' });

    expect(character.key).toBe('character:pc_1');
    expect(character.isCharacter).toBe(true);
    expect(entity.key).toBe('encounter_entity:wolf_1');
    expect(entity.isCharacter).toBe(false);
  });

  it('is the same subject for the same kind and id', () => {
    expect(
      RuntimeSubject.of({ kind: 'character', id: 'pc_1' }).equals(
        RuntimeSubject.of({ kind: 'character', id: 'pc_1' })
      )
    ).toBe(true);
    expect(
      RuntimeSubject.of({ kind: 'character', id: 'pc_1' }).equals(
        RuntimeSubject.of({ kind: 'encounter_entity', id: 'pc_1' })
      )
    ).toBe(false);
    expect(RuntimeSubject.of({ kind: 'character', id: 'pc_1' }).toRef()).toEqual({
      kind: 'character',
      id: 'pc_1'
    });
  });
});
