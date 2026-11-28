import { describe, expect, it } from 'vitest';
import { NarrativeStatePromotedEvent } from './events/narrative-state-promoted.event';
import { NarrativeStateResolvedEvent } from './events/narrative-state-resolved.event';
import { NarrativeThreadChangedEvent } from './events/narrative-thread-changed.event';
import { ThreadKind } from './narrative-kinds';
import { NarrativeThread, type NarrativeThreadData } from './narrative-thread';
import { TypedRef } from './value-objects/typed-ref';

const seer = TypedRef.of({ kind: 'npc', id: 'seer' });
const sanctum = TypedRef.of({ kind: 'location', id: 'sanctum' });

/** A stored thread of `campaign-1` with `status`, open to anything but its fixed fields. */
function storedThread(status: NarrativeThreadData['status']): NarrativeThread {
  return NarrativeThread.restore({
    id: 'thr-1',
    campaignId: 'campaign-1',
    kind: 'unresolved_debt',
    title: "The seer's debt",
    subjectRefKind: 'npc',
    subjectRefId: 'seer',
    targetRefKind: 'location',
    targetRefId: 'sanctum',
    summary: 'The seer owes the sanctum.',
    visibility: 'public',
    promotion: 'none',
    status
  });
}

const advance = {
  kind: 'unresolved_debt',
  title: 'The debt comes due',
  summary: 'The sanctum calls the debt in.'
};

describe('NarrativeThread', () => {
  it('opens a thread with the kind default visibility, no promotion and the open status', () => {
    const thread = NarrativeThread.open(
      'thr-1',
      'campaign-1',
      new ThreadKind('unresolved_debt', {
        id: 'unresolved_debt',
        subjectKinds: ['npc'],
        targetKinds: ['location'],
        defaultVisibility: 'reveal_later'
      }),
      { ...advance, subject: seer, target: sanctum }
    );

    expect(thread.toData()).toEqual({
      id: 'thr-1',
      campaignId: 'campaign-1',
      kind: 'unresolved_debt',
      title: 'The debt comes due',
      subjectRefKind: 'npc',
      subjectRefId: 'seer',
      targetRefKind: 'location',
      targetRefId: 'sanctum',
      summary: 'The sanctum calls the debt in.',
      visibility: 'reveal_later',
      promotion: 'none',
      status: 'open'
    });
    expect(thread.getUncommittedEvents()).toEqual([
      new NarrativeThreadChangedEvent('campaign-1', {
        stateId: 'thr-1',
        kind: 'unresolved_debt',
        title: 'The debt comes due',
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'location', id: 'sanctum' },
        summary: 'The sanctum calls the debt in.',
        visibility: 'reveal_later',
        promotion: 'none',
        status: 'open'
      })
    ]);
  });

  it('opens a thread already advanced, without refs, when the request says so', () => {
    const thread = NarrativeThread.open('thr-1', 'campaign-1', new ThreadKind('omen', null), {
      kind: 'omen',
      title: 'Smoke on the water',
      summary: 'The omen keeps returning.',
      visibility: 'gm_hidden',
      promotion: 'gm_context',
      nextStatus: 'advanced'
    });

    expect(thread.toData()).toMatchObject({
      subjectRefKind: null,
      targetRefKind: null,
      visibility: 'gm_hidden',
      promotion: 'gm_context',
      status: 'advanced'
    });
  });

  it('refuses to open a thread whose refs its kind does not take', () => {
    const kind = new ThreadKind('unresolved_debt', {
      id: 'unresolved_debt',
      subjectKinds: ['npc'],
      targetKinds: ['location'],
      defaultVisibility: 'public'
    });

    expect(() =>
      NarrativeThread.open('thr-1', 'campaign-1', kind, { ...advance, subject: sanctum })
    ).toThrow('Invalid subject ref kind "location" for thread kind "unresolved_debt"');
  });

  it.each([
    ['open', 'advanced'],
    ['open', 'open'],
    ['advanced', 'advanced'],
    ['advanced', 'open']
  ] as const)('advances an %s thread to %s', (from, to) => {
    const thread = storedThread(from);

    thread.advance({ ...advance, subject: seer, nextStatus: to });

    expect(thread.status).toBe(to);
    expect(thread.toData()).toMatchObject({ title: advance.title, summary: advance.summary });
    expect(thread.getUncommittedEvents()).toEqual([
      new NarrativeThreadChangedEvent('campaign-1', {
        stateId: 'thr-1',
        kind: 'unresolved_debt',
        title: advance.title,
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'location', id: 'sanctum' },
        summary: advance.summary,
        visibility: 'public',
        promotion: 'none',
        status: to
      })
    ]);
  });

  it('keeps the status of an advance that names none', () => {
    const thread = storedThread('advanced');

    thread.advance(advance);

    expect(thread.status).toBe('advanced');
  });

  it.each([
    ['kind', { kind: 'other_kind' }, 'Cannot change thread kind for thr-1'],
    ['subject', { subject: sanctum }, 'Cannot change thread subject for thr-1'],
    ['target', { target: seer }, 'Cannot change thread target for thr-1'],
    ['visibility', { visibility: 'gm_hidden' }, 'Cannot change thread visibility for thr-1'],
    ['promotion', { promotion: 'gm_context' }, 'Cannot change thread promotion for thr-1']
  ] as const)('refuses an advance that changes its %s', (_field, change, message) => {
    const thread = storedThread('open');

    expect(() => {
      thread.advance({ ...advance, ...change });
    }).toThrow(message);
    expect(thread.getUncommittedEvents()).toEqual([]);
  });

  it.each(['resolved', 'closed', 'superseded'] as const)(
    'refuses to advance a %s thread, with or without a next status',
    (status) => {
      const thread = storedThread(status);

      expect(() => {
        thread.advance({ ...advance, nextStatus: 'open' });
      }).toThrow(`Cannot advance thread thr-1: it is ${status}`);
      expect(() => {
        thread.advance(advance);
      }).toThrow(`Cannot advance thread thr-1: it is ${status}`);
      expect(thread.status).toBe(status);
      expect(thread.getUncommittedEvents()).toEqual([]);
    }
  );

  it('checks the fixed fields before the terminal status, so their errors stay first', () => {
    expect(() => {
      storedThread('resolved').advance({ ...advance, kind: 'other_kind' });
    }).toThrow('Cannot change thread kind for thr-1');
  });

  it.each(['open', 'advanced', 'resolved'] as const)('promotes a %s thread', (status) => {
    const thread = storedThread(status);

    thread.promote('mechanical_candidate');

    expect(thread.promotion).toBe('mechanical_candidate');
    expect(thread.getUncommittedEvents()).toEqual([
      new NarrativeStatePromotedEvent('campaign-1', {
        stateType: 'thread',
        stateId: 'thr-1',
        promotion: 'mechanical_candidate',
        visibility: 'public',
        status
      })
    ]);
  });

  it.each([
    ['open', 'resolved'],
    ['open', 'closed'],
    ['open', 'superseded'],
    ['advanced', 'resolved'],
    ['advanced', 'closed'],
    ['advanced', 'superseded']
  ] as const)('resolves an %s thread as %s', (from, to) => {
    const thread = storedThread(from);

    thread.resolve(to, 'settled', to === 'superseded' ? 'thr-2' : undefined);

    expect(thread.status).toBe(to);
    expect(thread.isTerminal).toBe(true);
    expect(thread.getUncommittedEvents()).toEqual([
      new NarrativeStateResolvedEvent('campaign-1', {
        stateType: 'thread',
        stateId: 'thr-1',
        fromStatus: from,
        toStatus: to,
        reasonCode: 'settled',
        replacementStateId: to === 'superseded' ? 'thr-2' : undefined,
        visibility: 'public'
      })
    ]);
  });

  it('refuses a terminal status threads do not have, and an empty reason', () => {
    const thread = storedThread('open');

    expect(() => {
      thread.resolve('retired', 'gone');
    }).toThrow('Invalid terminal transition for thread');
    expect(() => {
      thread.resolve('closed', '  ');
    }).toThrow('resolveNarrativeState requires a non-empty reasonCode');
    expect(thread.getUncommittedEvents()).toEqual([]);
  });

  it.each(['resolved', 'closed', 'superseded'] as const)(
    'refuses to resolve a %s thread again',
    (status) => {
      const thread = storedThread(status);

      expect(() => {
        thread.resolve('closed', 'again');
      }).toThrow(`Cannot resolve thread thr-1: it is ${status}`);
      expect(thread.getUncommittedEvents()).toEqual([]);
    }
  );

  it('refuses to be its own replacement', () => {
    const thread = storedThread('open');

    expect(() => {
      thread.resolve('superseded', 'replaced', 'thr-1');
    }).toThrow('Cannot resolve thread thr-1: a state cannot replace itself');
    expect(thread.status).toBe('open');
  });
});
