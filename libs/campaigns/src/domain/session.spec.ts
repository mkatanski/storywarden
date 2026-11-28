import { describe, expect, it } from 'vitest';
import { RecapUpdatedEvent } from './events/recap-updated.event';
import { SceneUpdatedEvent } from './events/scene-updated.event';
import { SessionEndedEvent } from './events/session-ended.event';
import { SessionStartedEvent } from './events/session-started.event';
import type { SceneState } from './scene.types';
import { Session } from './session';
import { DEFAULT_SCENE_STATE } from './value-objects/scene';

const ruins: SceneState = {
  locationId: 'ruins',
  title: 'Ruins',
  summary: 'Broken pillars.',
  activeNpcIds: ['seer'],
  openThreads: [],
  round: 2
};

function stored(status: 'open' | 'closed', scene: SceneState | null = null, recap = '') {
  return Session.restore(
    { id: 'session-1', campaignId: 'camp-1', title: 'Session 1', recap, status, closedAt: null },
    scene
  );
}

describe('Session', () => {
  it('starts open, with an empty recap, at the default scene', () => {
    const session = Session.start({ id: 'session-1', campaignId: 'camp-1', title: 'Session 1' });

    expect(session.status).toBe('open');
    expect(session.recap).toBe('');
    expect(session.hasStoredScene).toBe(false);
    expect(session.scene).toEqual(DEFAULT_SCENE_STATE);
    expect(session.getUncommittedEvents()).toEqual([
      new SessionStartedEvent('session-1', 'camp-1', 'Session 1')
    ]);
  });

  it('carries over the recap and the scene of the session before it', () => {
    const session = Session.start({
      id: 'session-2',
      campaignId: 'camp-1',
      title: Session.numberedTitle(2),
      previous: stored('closed', ruins, 'They rested.')
    });

    expect(session.title).toBe('Session 2');
    expect(session.recap).toBe('They rested.');
    expect(session.scene).toEqual(ruins);
    expect(session.hasStoredScene).toBe(true);
  });

  it('updates its scene with the usable fields of a patch', () => {
    const session = stored('open', ruins);

    const scene = session.updateScene({ title: 'Flooded Ruins', round: -1, summary: '' });

    expect(scene).toEqual({ ...ruins, title: 'Flooded Ruins', summary: '' });
    expect(session.scene).toEqual(scene);
    expect(session.getUncommittedEvents()).toEqual([new SceneUpdatedEvent('session-1', scene)]);
  });

  it('updates the default scene when it has none of its own', () => {
    const session = stored('open');

    expect(session.updateScene({ locationId: 'gate' })).toEqual({
      ...DEFAULT_SCENE_STATE,
      locationId: 'gate'
    });
  });

  it('settles at the default scene once, and keeps a scene it has', () => {
    const fresh = stored('open');
    const framed = stored('open', ruins);

    expect(fresh.settleScene()).toBe(true);
    expect(fresh.settleScene()).toBe(false);
    expect(framed.settleScene()).toBe(false);
    expect(fresh.hasStoredScene).toBe(true);
    expect(fresh.getUncommittedEvents()).toEqual([
      new SceneUpdatedEvent('session-1', DEFAULT_SCENE_STATE)
    ]);
    expect(framed.scene).toEqual(ruins);
  });

  it('adds an exchange to its recap', () => {
    const session = stored('open', null, 'GM: Welcome.');

    const recap = session.recordExchange('I look around.', 'Rain falls.');

    expect(recap).toBe('GM: Welcome.\nPlayer: I look around.\nGM: Rain falls.');
    expect(session.recap).toBe(recap);
    expect(session.getUncommittedEvents()).toEqual([new RecapUpdatedEvent('session-1', recap)]);
  });

  it('ends once: a second end changes and records nothing', () => {
    const session = stored('open');

    expect(session.end()).toBe(true);
    expect(session.end()).toBe(false);
    expect(session.status).toBe('closed');
    expect(session.getUncommittedEvents()).toEqual([new SessionEndedEvent('session-1', 'camp-1')]);
  });

  it('does not end a session that is closed already', () => {
    const session = stored('closed');

    expect(session.end()).toBe(false);
    expect(session.getUncommittedEvents()).toEqual([]);
  });
});
