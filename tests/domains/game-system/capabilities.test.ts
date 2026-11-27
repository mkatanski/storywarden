import { describe, expect, it } from 'vitest';
import { capabilityDeclarationSchema } from '#domains/game-system/capabilities.js';
import {
  advancementStateSchema,
  derivedOutputDocumentSchema
} from '#domains/actors/advancement/types.js';
import { packScopedRefSchema } from '#domains/rules/types.js';

describe('capability foundation types', () => {
  it('accepts each approved capability family once', () => {
    expect(
      capabilityDeclarationSchema.parse({
        families: [
          'rules_compendium_access',
          'advancement_derived_actor_state',
          'owned_runtime_collections',
          'entity_instantiation'
        ],
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          config: 'capabilities/advancement-derived-state.yaml'
        }
      })
    ).toEqual({
      families: [
        'rules_compendium_access',
        'advancement_derived_actor_state',
        'owned_runtime_collections',
        'entity_instantiation'
      ],
      advancementDerivedActorState: {
        provider: 'dnd5e_srd_v1',
        config: 'capabilities/advancement-derived-state.yaml'
      }
    });
  });

  it('rejects duplicate capability family declarations', () => {
    expect(() =>
      capabilityDeclarationSchema.parse({
        families: ['rules_compendium_access', 'rules_compendium_access']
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
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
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
      providerId: 'dnd5e_srd_v1',
      providerVersion: '1',
      sourceSheetVersion: 2,
      compiledAt: '2026-04-20T12:00:00.000Z',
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
    expect(() => packScopedRefSchema.parse({ id: 'magic_missile' })).toThrowError(/kind/i);
  });

  it('requires advancement-derived-state config when the family is declared', () => {
    expect(
      capabilityDeclarationSchema.parse({
        families: ['advancement_derived_actor_state'],
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          config: 'capabilities/advancement-derived-state.yaml'
        }
      })
    ).toEqual({
      families: ['advancement_derived_actor_state'],
      advancementDerivedActorState: {
        provider: 'dnd5e_srd_v1',
        config: 'capabilities/advancement-derived-state.yaml'
      }
    });

    expect(() =>
      capabilityDeclarationSchema.parse({
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          config: 'capabilities/advancement-derived-state.yaml'
        }
      })
    ).toThrowError(/advancement_derived_actor_state/i);
  });

  it('requires derived-output metadata and rejects duplicate non-access ids', () => {
    expect(
      derivedOutputDocumentSchema.parse({
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'granted_feature',
            ref: { kind: 'feature', id: 'fighting_style' }
          },
          {
            kind: 'access_ref',
            id: 'granted_feature',
            ref: { kind: 'feature', id: 'second_wind' }
          }
        ]
      })
    ).toEqual(
      expect.objectContaining({
        providerId: 'dnd5e_srd_v1',
        sourceSheetVersion: 2
      })
    );

    expect(() =>
      derivedOutputDocumentSchema.parse({
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'granted_feature',
            ref: { kind: 'feature', id: 'fighting_style' }
          },
          { kind: 'numeric_value', id: 'granted_feature', value: 1 }
        ]
      })
    ).toThrowError(/Duplicate derived output id: granted_feature/);

    expect(() =>
      derivedOutputDocumentSchema.parse({
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [
          { kind: 'numeric_value', id: 'proficiency_bonus', value: 2 },
          { kind: 'numeric_value', id: 'proficiency_bonus', value: 3 }
        ]
      })
    ).toThrowError(/Duplicate derived output id: proficiency_bonus/);
  });
});
