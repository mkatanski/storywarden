import { describe, expect, it } from 'vitest';
import { runtimeSubjectRefSchema } from '../../src/runtime-subjects/types.js';

describe('runtimeSubjectRefSchema', () => {
  it('accepts character and encounter_entity subject refs', () => {
    expect(
      runtimeSubjectRefSchema.parse({
        kind: 'character',
        id: 'pc-1'
      })
    ).toEqual({
      kind: 'character',
      id: 'pc-1'
    });

    expect(
      runtimeSubjectRefSchema.parse({
        kind: 'encounter_entity',
        id: 'goblin-1'
      })
    ).toEqual({
      kind: 'encounter_entity',
      id: 'goblin-1'
    });
  });

  it('rejects any other subject kind', () => {
    expect(() =>
      runtimeSubjectRefSchema.parse({
        kind: 'npc',
        id: 'npc-1'
      })
    ).toThrow();
  });
});
