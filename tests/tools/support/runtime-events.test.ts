import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import {
  aggregateRuntimeEventVisibility,
  appendCharacterStateReconciledEvent
} from '../../../src/tools/support/runtime-events.js';
import { seedToolContext } from './seed-tool-context.js';

describe('aggregateRuntimeEventVisibility', () => {
  it('uses explicit most-restrictive precedence rather than input order', () => {
    expect(aggregateRuntimeEventVisibility(['reveal_later', 'gm_hidden', 'owner_audit'])).toBe(
      'gm_hidden'
    );
    expect(aggregateRuntimeEventVisibility(['owner_audit', 'reveal_later', 'gm_hidden'])).toBe(
      'gm_hidden'
    );
    expect(aggregateRuntimeEventVisibility(['public', 'reveal_later', 'owner_audit'])).toBe(
      'owner_audit'
    );
    expect(aggregateRuntimeEventVisibility([])).toBe('public');
  });
});

describe('appendCharacterStateReconciledEvent', () => {
  it('keeps reconciliation events restrictive when the payload includes prior hidden visibility', () => {
    const { ctx, eventLog, sessionId } = seedToolContext();
    const visibilityChangedResources = [
      {
        resourceId: 'stamina',
        fromVisibility: 'gm_hidden' as const,
        toVisibility: 'public' as const
      }
    ];

    appendCharacterStateReconciledEvent(ctx, {
      characterId: 'pc_1',
      reconciliation: {
        trigger: 'startup',
        initializedResources: [],
        clampedResources: [],
        maxValueChangedResources: [],
        visibilityChangedResources
      }
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'character_state_reconciled',
        visibility: 'gm_hidden',
        payload: expect.objectContaining({ visibilityChangedResources })
      })
    ]);
  });
});
