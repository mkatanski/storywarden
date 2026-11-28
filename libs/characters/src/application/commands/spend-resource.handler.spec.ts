import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { ResourceStateChangedEvent } from '../../domain/events/resource-state-changed.event';
import { charactersSystem } from '../../testing/characters-systems';
import { closeRuntimeState, openRuntimeStateSpec } from '../../testing/runtime-state-fixture';
import { SpendResourceCommand } from './spend-resource.command';
import { SpendResourceHandler } from './spend-resource.handler';

afterEach(closeRuntimeState);

const pc1 = { kind: 'character', id: 'pc_1' } as const;

/** `pc_1` with `stamina` at 2/6, read through a session that counts how often its turn is read. */
async function openSpec() {
  const spec = await openRuntimeStateSpec(
    charactersSystem({
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'owner_audit',
            initialValue: { kind: 'fixed', value: 6 },
            maxValue: { kind: 'fixed', value: 6 }
          }
        ],
        recoveries: []
      }
    })
  );
  const reads = { count: 0 };
  const session: SessionContext = {
    ...spec.session,
    get turn() {
      reads.count += 1;
      return undefined;
    }
  };

  spec.providers.runtimeSubjectResources.upsert({
    subject: pc1,
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'owner_audit'
  });

  return { ...spec, session, reads };
}

describe('SpendResourceHandler', () => {
  it('logs the change with the resource visibility, reading the turn once, and publishes its event', async () => {
    const spec = await openSpec();

    const change = await spec.moduleRef.get(SpendResourceHandler).execute(
      new SpendResourceCommand(spec.session, {
        subject: pc1,
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'sprint'
      })
    );

    expect(spec.eventLog.listRecent(spec.session.sessionId)).toEqual([
      expect.objectContaining({
        kind: 'resource_state_changed',
        visibility: 'owner_audit',
        payload: expect.objectContaining({ changeKind: 'spent', source: 'runtime_tool' })
      })
    ]);
    expect(spec.reads.count).toBe(1);
    expect(spec.published).toEqual([new ResourceStateChangedEvent(change)]);
  });

  it('refuses to spend more than the resource holds, without reading the turn, logging or publishing', async () => {
    const spec = await openSpec();

    await expect(
      spec.commandBus.execute(
        new SpendResourceCommand(spec.session, {
          subject: pc1,
          resourceId: 'stamina',
          amount: 3,
          reasonCode: 'sprint'
        })
      )
    ).rejects.toThrow('Cannot spend 3 from stamina; current value is 2');
    expect(spec.reads.count).toBe(0);
    expect(spec.eventLog.listRecent(spec.session.sessionId)).toEqual([]);
    expect(spec.published).toEqual([]);
    expect(spec.providers.runtimeSubjectResources.get(pc1, 'stamina')).toMatchObject({
      currentValue: 2
    });
  });
});
