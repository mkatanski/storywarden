import { describe, expect, it } from 'vitest';
import { NarrativeKindCatalog } from './narrative-kind-catalog';
import { TypedRef } from './value-objects/typed-ref';

const seer = TypedRef.of({ kind: 'npc', id: 'seer' });
const nim = TypedRef.of({ kind: 'character', id: 'pc-1' });

describe('NarrativeKindCatalog', () => {
  it('takes every kind, with no rules, when the module defines no narrative kinds', () => {
    const catalog = new NarrativeKindCatalog(undefined);
    const relationship = catalog.relationship('anything');

    expect(relationship.endpoints(seer, nim)).toEqual({ source: seer, target: nim });
    expect(() => {
      relationship.assertValues({ strengthValue: 1.5, rankKey: 'high' });
    }).not.toThrow();
    expect(relationship.visibility(undefined)).toBe('public');
    expect(catalog.consequence('anything').visibility('gm_hidden')).toBe('gm_hidden');
    expect(catalog.thread('anything').visibility(undefined)).toBe('public');
  });

  it('refuses a kind the module does not define, in each category', () => {
    const catalog = new NarrativeKindCatalog({
      relationshipKinds: [],
      consequenceKinds: [],
      detailSchemas: {},
      threadKinds: []
    });

    expect(() => catalog.relationship('rivalry')).toThrow('Unknown relationship kind: rivalry');
    expect(() => catalog.consequence('omen')).toThrow('Unknown consequence kind: omen');
    expect(() => catalog.thread('quest')).toThrow('Unknown thread kind: quest');
  });

  it('orders the endpoints of a non-directional relationship one way, and keeps a directional one', () => {
    const catalog = new NarrativeKindCatalog({
      relationshipKinds: [
        {
          id: 'bond',
          sourceKinds: ['npc', 'character'],
          targetKinds: ['npc', 'character'],
          directional: false,
          valueMode: 'none',
          defaultVisibility: 'public'
        },
        {
          id: 'trust',
          sourceKinds: ['character'],
          targetKinds: ['npc'],
          directional: true,
          valueMode: 'integer',
          defaultVisibility: 'public'
        }
      ],
      consequenceKinds: [],
      detailSchemas: {},
      threadKinds: []
    });

    expect(catalog.relationship('bond').endpoints(seer, nim)).toEqual({
      source: nim,
      target: seer
    });
    expect(catalog.relationship('trust').endpoints(nim, seer)).toEqual({
      source: nim,
      target: seer
    });
    expect(() => catalog.relationship('trust').endpoints(seer, nim)).toThrow(
      'Invalid source ref kind "npc" for relationship kind "trust"'
    );
    expect(() => {
      catalog.relationship('trust').assertValues({ strengthValue: 1.5 });
    }).toThrow('Relationship kind "trust" requires an integer strengthValue');
  });

  it('reports a consequence kind whose detail schema the definitions lack', () => {
    const catalog = new NarrativeKindCatalog({
      relationshipKinds: [],
      consequenceKinds: [
        {
          id: 'favor_owed',
          subjectKinds: ['npc'],
          targetKinds: ['campaign'],
          scopes: ['campaign'],
          detailSchema: 'favor_owed',
          defaultVisibility: 'owner_audit'
        }
      ],
      detailSchemas: {},
      threadKinds: []
    });

    expect(() => {
      catalog.consequence('favor_owed').assertDetail({});
    }).toThrow('Missing detail schema "favor_owed" for consequence kind "favor_owed"');
  });
});
