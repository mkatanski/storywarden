import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeConsequenceRecordedEvent } from '../../domain/events/narrative-consequence-recorded.event';
import {
  closeNarrative,
  openNarrative,
  toolSpecDefinitions
} from '../../testing/narrative-fixture';
import { RecordNarrativeConsequenceCommand } from './record-narrative-consequence.command';
import { RecordNarrativeConsequenceHandler } from './record-narrative-consequence.handler';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';

afterEach(closeNarrative);

async function openWithSeer() {
  const fixture = await openNarrative(toolSpecDefinitions());

  await fixture.commandBus.execute(
    new RegisterNarrativeRefCommand(fixture.session, {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    })
  );
  fixture.published.splice(0);
  return fixture;
}

describe('RecordNarrativeConsequenceHandler', () => {
  it('records a consequence, logs it with its visibility and publishes its event', async () => {
    const fixture = await openWithSeer();
    const { campaignId, session, turn } = fixture;
    const command = new RecordNarrativeConsequenceCommand(session, {
      kind: 'favor_owed',
      subject: { kind: 'npc', id: 'seer' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign',
      summary: 'The seer owes the campaign a favor.',
      detail: { clue: 'smoke' },
      visibility: 'gm_hidden'
    });

    const recorded = await fixture.moduleRef
      .get(RecordNarrativeConsequenceHandler)
      .execute(command);
    const again = await fixture.commandBus.execute(command);
    const payload = {
      stateId: recorded.id,
      kind: 'favor_owed',
      subject: { kind: 'npc', id: 'seer' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign' as const,
      summary: 'The seer owes the campaign a favor.',
      detail: { clue: 'smoke' },
      visibility: 'gm_hidden' as const,
      promotion: 'none' as const,
      status: 'active' as const
    };

    expect(again.id).not.toBe(recorded.id);
    expect(recorded).toMatchObject({ detailJson: '{"clue":"smoke"}', visibility: 'gm_hidden' });
    expect(fixture.eventLog.listRecent(fixture.sessionId, 2)[1]).toEqual(
      expect.objectContaining({
        kind: 'narrative_consequence_recorded',
        visibility: 'gm_hidden',
        turnId: turn.id,
        payload
      })
    );
    expect(fixture.published).toEqual([
      new NarrativeConsequenceRecordedEvent(campaignId, payload),
      new NarrativeConsequenceRecordedEvent(campaignId, { ...payload, stateId: again.id })
    ]);
  });

  it('logs and publishes nothing when the detail breaks its schema', async () => {
    const fixture = await openWithSeer();
    const logged = fixture.eventLog.listRecent(fixture.sessionId, 100).length;

    await expect(
      fixture.commandBus.execute(
        new RecordNarrativeConsequenceCommand(fixture.session, {
          kind: 'favor_owed',
          subject: { kind: 'npc', id: 'seer' },
          scope: 'campaign',
          summary: 'No clue.',
          detail: {}
        })
      )
    ).rejects.toThrow(/^Narrative consequence detail validation failed for kind "favor_owed": /);
    expect(fixture.consequences.listByCampaign(fixture.campaignId)).toEqual([]);
    expect(fixture.eventLog.listRecent(fixture.sessionId, 100)).toHaveLength(logged);
    expect(fixture.published).toEqual([]);
  });
});
