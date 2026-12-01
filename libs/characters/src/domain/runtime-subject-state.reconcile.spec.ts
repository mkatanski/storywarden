import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { EffectsDocument, ResourcesDocument } from './character-state.types';
import { CharacterStateReconciledEvent } from './events/character-state-reconciled.event';
import { ResourceReconciledEvent } from './events/resource-reconciled.event';
import { RuntimeSubjectState } from './runtime-subject-state';
import { resolveResourceValue } from './state-reconciliation';
import { UnreconcilableStateError } from './unreconcilable-state.error';

const pc1 = { kind: 'character', id: 'pc_1' } as const;

const resources: ResourcesDocument = {
  resources: [
    {
      id: 'stamina',
      visibility: 'public',
      initialValue: { kind: 'fixed', value: 3 },
      maxValue: {
        kind: 'character_pointer',
        source: 'module_sheet',
        path: '/mechanics/staminaCap',
        default: 6
      }
    },
    {
      id: 'focus',
      visibility: 'gm_hidden',
      initialValue: { kind: 'fixed', value: 5 },
      maxValue: { kind: 'character_pointer', source: 'derived_cache', path: '/caps/focus' }
    },
    {
      id: 'luck',
      visibility: 'owner_audit',
      initialValue: { kind: 'fixed', value: 1 },
      maxValue: { kind: 'fixed', value: 3 }
    }
  ],
  recoveries: []
};

const effects: EffectsDocument = {
  effects: [
    {
      id: 'guard',
      visibility: 'public',
      exclusiveBehavior: 'reject',
      duration: { kind: 'indefinite' }
    }
  ]
};

/** A sheet with a stamina cap of 4 and a focus cap of 2. */
const sheet = {
  moduleSheet: { mechanics: { staminaCap: 4 } },
  derivedCache: { caps: { focus: 2 } }
};

describe('RuntimeSubjectState.reconcile', () => {
  it('starts each missing resource at its initial value, at most its maximum, in definition order', () => {
    const state = RuntimeSubjectState.restore(pc1, [], []);

    const reconciliation = state.reconcile({ resources, effects }, sheet, 'imported');

    expect(reconciliation).toEqual({
      trigger: 'imported',
      initializedResources: ['stamina', 'focus', 'luck'],
      clampedResources: [],
      maxValueChangedResources: [],
      visibilityChangedResources: []
    });
    expect(state.getUncommittedEvents()).toEqual([
      new ResourceReconciledEvent(pc1, 'stamina', 3, 4, 'public'),
      new ResourceReconciledEvent(pc1, 'focus', 2, 2, 'gm_hidden'),
      new ResourceReconciledEvent(pc1, 'luck', 1, 3, 'owner_audit'),
      new CharacterStateReconciledEvent('pc_1', reconciliation)
    ]);
    const { pool } = state.resource('stamina');

    expect([pool.currentValue, pool.maxValue]).toEqual([3, 4]);
    expect(state.resource('focus').visibility).toBe('gm_hidden');
  });

  it('clamps existing resources to their new maximum and takes the defined visibility', () => {
    const state = RuntimeSubjectState.restore(
      pc1,
      [
        { resourceId: 'stamina', currentValue: 6, maxValue: 6, visibility: 'public' },
        { resourceId: 'focus', currentValue: 1, maxValue: 2, visibility: 'public' },
        { resourceId: 'luck', currentValue: 2, maxValue: 3, visibility: 'owner_audit' }
      ],
      []
    );

    expect(state.reconcile({ resources, effects }, sheet, 'reloaded')).toEqual({
      trigger: 'reloaded',
      initializedResources: [],
      clampedResources: [{ resourceId: 'stamina', fromCurrentValue: 6, toCurrentValue: 4 }],
      maxValueChangedResources: [{ resourceId: 'stamina', fromMaxValue: 6, toMaxValue: 4 }],
      visibilityChangedResources: [
        { resourceId: 'focus', fromVisibility: 'public', toVisibility: 'gm_hidden' }
      ]
    });
  });

  it('refuses resources the module no longer defines, and writes nothing', () => {
    const state = RuntimeSubjectState.restore(
      pc1,
      [{ resourceId: 'mana', currentValue: 1, maxValue: 1, visibility: 'public' }],
      []
    );

    expect(() => state.reconcile({ resources, effects }, sheet, 'startup')).toThrow(
      UnreconcilableStateError
    );
    expect(() => state.reconcile({ resources, effects }, sheet, 'startup')).toThrow(
      'Cannot reconcile runtime resources without definitions: mana'
    );
    expect(state.getUncommittedEvents()).toEqual([]);
  });

  it('refuses active effects the module no longer defines, and writes nothing', () => {
    const state = RuntimeSubjectState.restore(
      pc1,
      [],
      [
        {
          id: 'fx_1',
          effectId: 'blessed',
          status: 'active',
          visibility: 'public',
          exclusiveSlotKey: null,
          durationJson: JSON.stringify({ kind: 'indefinite' })
        }
      ]
    );

    expect(() => state.reconcile({ resources, effects }, sheet, 'startup')).toThrow(
      'Cannot reconcile active effects without definitions: blessed'
    );
    expect(state.getUncommittedEvents()).toEqual([]);
  });
});

describe('RuntimeSubjectState.initializeResources', () => {
  const wolf = { kind: 'encounter_entity', id: 'wolf_1' } as const;

  it("starts a new entity's resources as a reconciliation starts missing ones, against its sheet, with no character event", () => {
    const state = RuntimeSubjectState.restore(wolf, [], []);

    expect(state.initializeResources({ resources, effects }, sheet)).toEqual([
      { resourceId: 'stamina', currentValue: 3, maxValue: 4, visibility: 'public' },
      { resourceId: 'focus', currentValue: 2, maxValue: 2, visibility: 'gm_hidden' },
      { resourceId: 'luck', currentValue: 1, maxValue: 3, visibility: 'owner_audit' }
    ]);
    expect(state.getUncommittedEvents()).toEqual([
      new ResourceReconciledEvent(wolf, 'stamina', 3, 4, 'public'),
      new ResourceReconciledEvent(wolf, 'focus', 2, 2, 'gm_hidden'),
      new ResourceReconciledEvent(wolf, 'luck', 1, 3, 'owner_audit')
    ]);
    expect(state.resource('luck').pool.currentValue).toBe(1);
  });

  it('starts nothing when the module defines no resources', () => {
    const state = RuntimeSubjectState.restore(wolf, [], []);

    expect(
      state.initializeResources({ resources: { resources: [], recoveries: [] }, effects }, sheet)
    ).toEqual([]);
    expect(state.getUncommittedEvents()).toEqual([]);
  });
});

describe('resolveResourceValue', () => {
  it('reads a non-negative whole number at the pointer, and the default (or zero) otherwise', () => {
    const pointer = (path: string, fallback?: number) => ({
      kind: 'character_pointer' as const,
      source: 'module_sheet' as const,
      path,
      ...(fallback === undefined ? {} : { default: fallback })
    });
    const view = {
      moduleSheet: { whole: 4, negative: -1, fraction: 1.5, text: '3' },
      derivedCache: {}
    };

    expect(resolveResourceValue({ kind: 'fixed', value: 7 }, view)).toBe(7);
    expect(resolveResourceValue(pointer('/whole'), view)).toBe(4);
    expect(resolveResourceValue(pointer('/negative', 2), view)).toBe(2);
    expect(resolveResourceValue(pointer('/fraction', 2), view)).toBe(2);
    expect(resolveResourceValue(pointer('/text'), view)).toBe(0);
    expect(resolveResourceValue(pointer('/missing', 5), view)).toBe(5);
  });
});
