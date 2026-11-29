import { describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { appendResourceStateChangedEvent } from './append-runtime-state-events';

describe('appendResourceStateChangedEvent', () => {
  it('logs resource_state_changed for an encounter-entity subject with the same payload shape', () => {
    const eventLog = createFakeEventLog();
    const subject = { kind: 'encounter_entity', id: 'wolf_1' } as const;
    const turn = { turnId: 'turn-1', policyVersionId: 1 };

    appendResourceStateChangedEvent({
      eventLog,
      metadata: turn,
      sessionId: 'session-1',
      source: 'runtime_tool',
      result: {
        subject,
        resourceId: 'stamina',
        changeKind: 'spent',
        before: { currentValue: 3, maxValue: 6 },
        after: { currentValue: 2, maxValue: 6 },
        reasonCode: 'bite',
        visibility: 'public'
      }
    });

    const event = defined(eventLog.events[0]);

    expect(event).toEqual(
      expect.objectContaining({
        kind: 'resource_state_changed',
        visibility: 'public',
        turn,
        payload: expect.objectContaining({
          subject,
          resourceId: 'stamina',
          changeKind: 'spent',
          reasonCode: 'bite'
        })
      })
    );
    expect(event.payload).not.toHaveProperty('characterId');
  });
});
