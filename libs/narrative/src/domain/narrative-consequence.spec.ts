import { describe, expect, it } from 'vitest';
import { compileJsonSchema } from '@storywarden/shared/util';
import { NarrativeConsequenceRecordedEvent } from './events/narrative-consequence-recorded.event';
import { NarrativeStatePromotedEvent } from './events/narrative-state-promoted.event';
import { NarrativeStateResolvedEvent } from './events/narrative-state-resolved.event';
import {
  NarrativeConsequence,
  parseDetailJson,
  type NarrativeConsequenceData
} from './narrative-consequence';
import { ConsequenceKind } from './narrative-kinds';
import { TypedRef } from './value-objects/typed-ref';

const favorOwed = new ConsequenceKind(
  'favor_owed',
  {
    id: 'favor_owed',
    subjectKinds: ['npc'],
    targetKinds: ['campaign'],
    scopes: ['campaign'],
    detailSchema: 'favor_owed',
    defaultVisibility: 'owner_audit'
  },
  compileJsonSchema({
    type: 'object',
    required: ['clue'],
    additionalProperties: false,
    properties: { clue: { type: 'string', minLength: 1 } }
  })
);

const seer = TypedRef.of({ kind: 'npc', id: 'seer' });
const campaign = TypedRef.of({ kind: 'campaign', id: 'campaign-1' });

/** A stored consequence of `campaign-1` with `status`. */
function storedConsequence(status: NarrativeConsequenceData['status']): NarrativeConsequence {
  return NarrativeConsequence.restore({
    id: 'con-1',
    campaignId: 'campaign-1',
    kind: 'favor_owed',
    subjectRefKind: 'npc',
    subjectRefId: 'seer',
    targetRefKind: 'campaign',
    targetRefId: 'campaign-1',
    scope: 'campaign',
    summary: 'The seer owes the campaign a favor.',
    detailJson: '{"clue":"smoke"}',
    visibility: 'owner_audit',
    promotion: 'none',
    status
  });
}

describe('NarrativeConsequence', () => {
  it('records an active consequence with its detail as JSON and its kind default visibility', () => {
    const consequence = NarrativeConsequence.record('con-1', 'campaign-1', favorOwed, {
      subject: seer,
      target: campaign,
      scope: 'campaign',
      summary: 'The seer owes the campaign a favor.',
      detail: { clue: 'smoke' }
    });

    expect(consequence.toData()).toEqual({
      id: 'con-1',
      campaignId: 'campaign-1',
      kind: 'favor_owed',
      subjectRefKind: 'npc',
      subjectRefId: 'seer',
      targetRefKind: 'campaign',
      targetRefId: 'campaign-1',
      scope: 'campaign',
      summary: 'The seer owes the campaign a favor.',
      detailJson: '{"clue":"smoke"}',
      visibility: 'owner_audit',
      promotion: 'none',
      status: 'active'
    });
    expect(consequence.getUncommittedEvents()).toEqual([
      new NarrativeConsequenceRecordedEvent('campaign-1', {
        stateId: 'con-1',
        kind: 'favor_owed',
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'campaign', id: 'campaign-1' },
        scope: 'campaign',
        summary: 'The seer owes the campaign a favor.',
        detail: { clue: 'smoke' },
        visibility: 'owner_audit',
        promotion: 'none',
        status: 'active'
      })
    ]);
  });

  it('checks the refs, then the scope, then the detail against its kind', () => {
    const record = {
      subject: seer,
      target: campaign,
      scope: 'campaign',
      summary: 'A favor.',
      detail: { clue: 'smoke' }
    } as const;

    expect(() =>
      NarrativeConsequence.record('con-1', 'campaign-1', favorOwed, {
        ...record,
        subject: campaign,
        scope: 'scene',
        detail: {}
      })
    ).toThrow('Invalid subject ref kind "campaign" for consequence kind "favor_owed"');
    expect(() =>
      NarrativeConsequence.record('con-1', 'campaign-1', favorOwed, {
        ...record,
        scope: 'scene',
        detail: {}
      })
    ).toThrow('Invalid scope "scene" for consequence kind "favor_owed"');
    expect(() =>
      NarrativeConsequence.record('con-1', 'campaign-1', favorOwed, { ...record, detail: {} })
    ).toThrow(/^Narrative consequence detail validation failed for kind "favor_owed": /);
  });

  it('promotes a consequence', () => {
    const consequence = storedConsequence('active');

    consequence.promote('gm_context');

    expect(consequence.getUncommittedEvents()).toEqual([
      new NarrativeStatePromotedEvent('campaign-1', {
        stateType: 'consequence',
        stateId: 'con-1',
        promotion: 'gm_context',
        visibility: 'owner_audit',
        status: 'active'
      })
    ]);
  });

  it.each(['resolved', 'superseded', 'retired'] as const)(
    'resolves an active consequence as %s',
    (to) => {
      const consequence = storedConsequence('active');

      consequence.resolve(to, 'paid back', 'rel-1');

      expect(consequence.status).toBe(to);
      expect(consequence.getUncommittedEvents()).toEqual([
        new NarrativeStateResolvedEvent('campaign-1', {
          stateType: 'consequence',
          stateId: 'con-1',
          fromStatus: 'active',
          toStatus: to,
          reasonCode: 'paid back',
          replacementStateId: 'rel-1',
          visibility: 'owner_audit'
        })
      ]);
    }
  );

  it('refuses closed, which consequences do not have', () => {
    expect(() => {
      storedConsequence('active').resolve('closed', 'done');
    }).toThrow('Invalid terminal transition for consequence');
  });

  it.each(['resolved', 'superseded', 'retired'] as const)(
    'refuses to resolve a %s consequence again',
    (status) => {
      const consequence = storedConsequence(status);

      expect(() => {
        consequence.resolve('retired', 'again');
      }).toThrow(`Cannot resolve consequence con-1: it is ${status}`);
      expect(consequence.getUncommittedEvents()).toEqual([]);
    }
  );

  it('refuses to be its own replacement', () => {
    expect(() => {
      storedConsequence('active').resolve('superseded', 'replaced', 'con-1');
    }).toThrow('Cannot resolve consequence con-1: a state cannot replace itself');
  });

  it('parses a stored detail, and reads text that is not JSON as null', () => {
    expect(parseDetailJson('{"clue":"smoke"}')).toEqual({ clue: 'smoke' });
    expect(parseDetailJson('{not json')).toBeNull();
  });
});
