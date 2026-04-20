import { describe, expect, it } from 'vitest';
import {
  advancementStateSchema,
  capabilityDeclarationSchema,
  derivedOutputDocumentSchema,
  packScopedRefSchema
} from '../../src/capabilities/types.js';

describe('capability foundation types', () => {
  it('accepts each approved phase 1 capability family once', () => {
    expect(
      capabilityDeclarationSchema.parse({
        families: [
          'rules_compendium_access',
          'advancement_derived_actor_state',
          'owned_runtime_collections',
          'entity_instantiation'
        ]
      })
    ).toEqual({
      families: [
        'rules_compendium_access',
        'advancement_derived_actor_state',
        'owned_runtime_collections',
        'entity_instantiation'
      ]
    });
  });

  it('rejects duplicate capability family declarations', () => {
    expect(() =>
      capabilityDeclarationSchema.parse({
        families: [
          'rules_compendium_access',
          'rules_compendium_access'
        ]
      })
    ).toThrowError(/Duplicate capability family id: rules_compendium_access/);
  });

  it('keeps canonical advancement state separate from derived outputs', () => {
    expect(
      advancementStateSchema.parse({
        tracks: [
          {
            trackId: 'class_progression',
            rank: 1,
            selections: [{ kind: 'class', id: 'fighter' }],
            breakpointIds: ['level_1']
          }
        ]
      })
    ).toEqual({
      tracks: [
        {
          trackId: 'class_progression',
          rank: 1,
          selections: [{ kind: 'class', id: 'fighter' }],
          breakpointIds: ['level_1']
        }
      ]
    });

    expect(
      derivedOutputDocumentSchema.parse({
        outputs: [
          { kind: 'numeric_value', id: 'armor_class', value: 15 },
          { kind: 'resource_ceiling', id: 'hit_dice', value: 3 },
          {
            kind: 'access_ref',
            id: 'prepared_spell',
            ref: { kind: 'spell', id: 'magic_missile' }
          },
          { kind: 'flag', id: 'is_proficient', value: true }
        ]
      })
    ).toEqual({
      outputs: [
        { kind: 'numeric_value', id: 'armor_class', value: 15 },
        { kind: 'resource_ceiling', id: 'hit_dice', value: 3 },
        {
          kind: 'access_ref',
          id: 'prepared_spell',
          ref: { kind: 'spell', id: 'magic_missile' }
        },
        { kind: 'flag', id: 'is_proficient', value: true }
      ]
    });
  });

  it('requires explicit kind and id for pack-scoped refs', () => {
    expect(() =>
      packScopedRefSchema.parse({ id: 'magic_missile' })
    ).toThrowError(/kind/i);
  });
});
