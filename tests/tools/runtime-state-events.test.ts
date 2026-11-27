import { describe, it } from 'vitest';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { appendResourceStateChangedEvent } from '#tools/runtime-state-events.js';
import { createFakeEventLog } from './support/fakes.js';

describe('runtime state events', () => {
  it('logs resource_state_changed for an encounter-entity subject with the same payload shape', () => {
    const eventLog = createFakeEventLog();
    const subject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

    appendResourceStateChangedEvent({
      eventLog,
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
