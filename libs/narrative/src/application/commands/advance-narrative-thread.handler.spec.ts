import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeThreadChangedEvent } from '../../domain/events/narrative-thread-changed.event';
import {
  closeNarrative,
  openNarrative,
  toolSpecDefinitions
} from '../../testing/narrative-fixture';
import { AdvanceNarrativeThreadCommand } from './advance-narrative-thread.command';
import { AdvanceNarrativeThreadHandler } from './advance-narrative-thread.handler';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';

afterEach(closeNarrative);

async function openWithRefs() {
  const fixture = await openNarrative(toolSpecDefinitions());

  for (const [refKind, refId] of [
    ['npc', 'seer'],
    ['location', 'sanctum']
  ] as const) {
    await fixture.commandBus.execute(
      new RegisterNarrativeRefCommand(fixture.session, { refKind, refId, displayName: refId })
    );
  }

  fixture.published.splice(0);
  return fixture;
}

describe('AdvanceNarrativeThreadHandler', () => {
  it('opens a thread, then advances it, logging and publishing each change', async () => {
    const fixture = await openWithRefs();
    const { campaignId, session, turn } = fixture;
    const thread = {
      kind: 'unresolved_debt',
      title: "The seer's debt",
      subject: { kind: 'npc', id: 'seer' },
      target: { kind: 'location', id: 'sanctum' },
      summary: 'The seer owes the sanctum.'
    } as const;

    const opened = await fixture.moduleRef
      .get(AdvanceNarrativeThreadHandler)
      .execute(new AdvanceNarrativeThreadCommand(session, thread));
    const advanced = await fixture.commandBus.execute(
      new AdvanceNarrativeThreadCommand(session, {
        threadId: opened.id,
        kind: 'unresolved_debt',
        title: 'The debt comes due',
        summary: 'The sanctum calls the debt in.',
        nextStatus: 'advanced'
      })
    );
    const payloadOf = (title: string, summary: string, status: 'open' | 'advanced') => ({
      stateId: opened.id,
      kind: 'unresolved_debt',
      title,
      subject: { kind: 'npc', id: 'seer' },
      target: { kind: 'location', id: 'sanctum' },
      summary,
      visibility: 'public' as const,
      promotion: 'none' as const,
      status
    });

    expect(opened).toMatchObject({ status: 'open', visibility: 'public', promotion: 'none' });
    expect(advanced).toMatchObject({
      id: opened.id,
      title: 'The debt comes due',
      status: 'advanced'
    });
    expect(fixture.eventLog.listRecent(fixture.sessionId, 2).reverse()).toEqual([
      expect.objectContaining({
        kind: 'narrative_thread_changed',
        visibility: 'public',
        turnId: turn.id,
        payload: payloadOf("The seer's debt", 'The seer owes the sanctum.', 'open')
      }),
      expect.objectContaining({
        kind: 'narrative_thread_changed',
        payload: payloadOf('The debt comes due', 'The sanctum calls the debt in.', 'advanced')
      })
    ]);
    expect(fixture.published).toEqual([
      new NarrativeThreadChangedEvent(
        campaignId,
        payloadOf("The seer's debt", 'The seer owes the sanctum.', 'open')
      ),
      new NarrativeThreadChangedEvent(
        campaignId,
        payloadOf('The debt comes due', 'The sanctum calls the debt in.', 'advanced')
      )
    ]);
  });

  it('logs and publishes nothing when the campaign has no thread with that id', async () => {
    const fixture = await openWithRefs();
    const logged = fixture.eventLog.listRecent(fixture.sessionId, 100).length;

    await expect(
      fixture.commandBus.execute(
        new AdvanceNarrativeThreadCommand(fixture.session, {
          threadId: 'missing_thread',
          kind: 'unresolved_debt',
          title: 'Nothing',
          summary: 'Nothing to advance.'
        })
      )
    ).rejects.toThrow('Narrative thread not found: missing_thread');
    expect(fixture.eventLog.listRecent(fixture.sessionId, 100)).toHaveLength(logged);
    expect(fixture.published).toEqual([]);
  });
});
