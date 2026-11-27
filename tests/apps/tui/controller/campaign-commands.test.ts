import { describe, expect, it } from 'vitest';
import { createTuiController } from '#apps/tui/controller/create-controller.js';
import type { Reply } from '#apps/tui/controller/state.js';
import {
  createFakeCharacters,
  createFakeOnboarding,
  createFakeSession,
  createFakeStorywarden,
  fakeCampaign,
  type FakeSession
} from './fake-storywarden.js';

const NO_ACTIVE_SESSION =
  'No active session. Use /campaign create or /campaign resume <campaign-id>.';
const NO_ACTIVE_CAMPAIGN =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';
const CAMPAIGN_HELP = [
  'Campaign commands:',
  '/campaign list',
  '/campaign create',
  '/campaign resume <campaign-id>',
  '/campaign end-session',
  '/campaign status',
  '/campaign draft <theme>'
].join('\n');

const system = (text: string): Reply => ({ role: 'system', text });
const gm = (text: string): Reply => ({ role: 'gm', text });

async function sessionController(session: FakeSession = createFakeSession(), opening = 'Opening.') {
  const storywarden = createFakeStorywarden({
    resumable: { 'campaign-1': { kind: 'session', session, opening: { text: opening } } }
  });
  const controller = createTuiController(storywarden);

  await controller.submit('/campaign resume campaign-1');

  return { controller, storywarden, session };
}

describe('the TUI controller outside a session', () => {
  it('starts idle with the welcome reply, the campaign help, and blocks play input', async () => {
    const controller = createTuiController(createFakeStorywarden());

    expect(controller.welcome()).toEqual(
      system(
        [
          'No active campaign or session.',
          'Use /systems to list installed systems.',
          'Use /campaign list to view saved campaigns.',
          'Use /campaign create to start a new campaign.',
          'Use /campaign resume <campaign-id> to reconnect.'
        ].join('\n')
      )
    );
    await expect(controller.submit('/campaign')).resolves.toEqual([system(CAMPAIGN_HELP)]);
    await expect(controller.submit('/campaign foo')).resolves.toEqual([system(CAMPAIGN_HELP)]);
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);
    await expect(controller.submit('look around')).resolves.toEqual([system(NO_ACTIVE_SESSION)]);
    await expect(controller.submit('/rules stealth')).resolves.toEqual([system(NO_ACTIVE_SESSION)]);
    await expect(controller.submit('/campaign draft misty vale')).resolves.toEqual([
      system('No active campaign. Use /campaign resume <campaign-id> first.')
    ]);
    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('No active session.')
    ]);
    expect(controller.getView().phase).toBe('idle');
  });

  it('lists installed systems', async () => {
    const storywarden = createFakeStorywarden();
    const controller = createTuiController(storywarden);

    await expect(controller.submit('/systems')).resolves.toEqual([
      system(
        'Example Fantasy (example-fantasy@0.2.0) | default=en | locales=en\nD&D 5e Basic (dnd5e-basic@1.0.0) | default=en | locales=en, pl'
      )
    ]);
    storywarden.listSystems.mockReturnValueOnce([]);
    await expect(controller.submit('/systems')).resolves.toEqual([system('No installed systems.')]);
  });

  it('reports an unknown campaign on resume and stays idle', async () => {
    const storywarden = createFakeStorywarden();
    const controller = createTuiController(storywarden);

    await expect(controller.submit('/campaign resume missing-campaign')).resolves.toEqual([
      system('Campaign not found: missing-campaign')
    ]);
    await expect(controller.submit('/campaign resume')).resolves.toEqual([
      system('Usage: /campaign resume <campaign-id>')
    ]);
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);
    expect(storywarden.resumeCampaign).toHaveBeenCalledTimes(1);
    expect(controller.getView().phase).toBe('idle');
  });

  it('lists saved campaigns with their latest session summary when present', async () => {
    const controller = createTuiController(
      createFakeStorywarden({
        campaigns: [
          {
            ...fakeCampaign({ id: 'campaign-7', name: 'Ashfall' }),
            latestSession: { title: 'Session 7', status: 'open' }
          }
        ]
      })
    );

    await expect(controller.submit('/campaign list')).resolves.toEqual([
      system(
        'Ashfall (campaign-7) | example-fantasy@0.2.0 | play=solo | latest-session=Session 7 [open]'
      )
    ]);
  });

  it('disposes the facade', () => {
    const storywarden = createFakeStorywarden();
    const controller = createTuiController(storywarden);

    controller.dispose();
    controller.dispose();

    expect(storywarden.dispose).toHaveBeenCalledTimes(2);
  });
});

describe('/campaign during a session', () => {
  it('resumes into a session with the opening as a gm reply', async () => {
    const storywarden = createFakeStorywarden({
      resumable: {
        'campaign-1': {
          kind: 'session',
          session: createFakeSession(),
          opening: { text: 'Opening: resume' }
        }
      }
    });
    const controller = createTuiController(storywarden);

    await expect(controller.submit('/campaign resume  campaign-1 ')).resolves.toEqual([
      gm('Opening: resume')
    ]);
    expect(storywarden.resumeCampaign).toHaveBeenCalledWith('campaign-1');
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system('Campaign: campaign-1\nSession: session-1')
    ]);
  });

  it('answers create and resume with A session is already active.', async () => {
    const { controller, storywarden } = await sessionController();

    await expect(controller.submit('/campaign create')).resolves.toEqual([
      system('A session is already active.')
    ]);
    await expect(controller.submit('/campaign resume campaign-2')).resolves.toEqual([
      system('A session is already active.')
    ]);
    expect(storywarden.resumeCampaign).toHaveBeenCalledTimes(1);
    expect(controller.getView().phase).toBe('session');
  });

  it('ends the session, returns to idle, resumes the campaign and drafts in the new session', async () => {
    const session = createFakeSession({
      wrapUp: 'Wrap-up: The camp settles and the spoils are counted.'
    });
    const onboarding = createFakeOnboarding({
      characters: createFakeCharacters(),
      session,
      opening: 'Opening: new_session'
    });
    const storywarden = createFakeStorywarden({
      onboarding,
      resumable: {
        'campaign-1': { kind: 'session', session, opening: { text: 'Opening: new_session' } }
      }
    });
    const controller = createTuiController(storywarden);

    await controller.submit('/campaign create');
    await controller.submit('example-fantasy@0.2.0');
    await controller.submit('Ashfall');
    await controller.submit('solo');
    await controller.submit('/character import apprentice-scout');

    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      gm('Wrap-up: The camp settles and the spoils are counted.'),
      system('Session ended.')
    ]);
    expect(session.end).toHaveBeenCalledTimes(1);
    expect(controller.getView().phase).toBe('idle');
    await expect(controller.submit('/campaign resume campaign-1')).resolves.toEqual([
      gm('Opening: new_session')
    ]);
    expect(controller.getView().phase).toBe('session');
    session.draftCampaign.mockResolvedValueOnce({
      title: 'Storm Frontier',
      slug: 'storm-frontier',
      files: [],
      canonPromoted: true
    });
    await expect(controller.submit('/campaign draft storm frontier')).resolves.toEqual([
      system('Campaign drafted: Storm Frontier')
    ]);
    expect(session.draftCampaign).toHaveBeenCalledWith('storm frontier');
  });

  it('closes the session even when GM wrap-up generation fails', async () => {
    const { controller, session } = await sessionController();

    session.end.mockResolvedValueOnce({ kind: 'wrap_up_failed', message: 'wrap-up failed' });

    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('GM wrap-up failed: wrap-up failed\n\nSession ended.')
    ]);
    expect(controller.getView().phase).toBe('idle');
  });

  it('answers only Session ended. when the wrap-up is blank', async () => {
    const { controller } = await sessionController(createFakeSession({ wrapUp: '  ' }));

    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('Session ended.')
    ]);
  });

  it('returns to idle after end-session and answers No active campaign for status', async () => {
    const { controller, session } = await sessionController();

    await controller.submit('/campaign end-session');

    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);
    await expect(controller.submit('/campaign draft misty vale')).resolves.toEqual([
      system('No active campaign. Use /campaign resume <campaign-id> first.')
    ]);
    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('No active session.')
    ]);
    await expect(controller.submit('look around')).resolves.toEqual([system(NO_ACTIVE_SESSION)]);
    expect(session.draftCampaign).not.toHaveBeenCalled();
    expect(session.runGmTurn).not.toHaveBeenCalled();
    expect(controller.getView().activeCampaign).toBeUndefined();
  });

  it('shows the campaign help for /campaign foo in a session', async () => {
    const { controller, session } = await sessionController();

    await expect(controller.submit('/campaign foo')).resolves.toEqual([system(CAMPAIGN_HELP)]);
    await expect(controller.submit('/campaign')).resolves.toEqual([system(CAMPAIGN_HELP)]);
    expect(session.draftCampaign).not.toHaveBeenCalled();
    expect(session.runGmTurn).not.toHaveBeenCalled();
  });

  it('answers the draft usage line without a theme', async () => {
    const { controller, session } = await sessionController();

    await expect(controller.submit('/campaign draft')).resolves.toEqual([
      system('Usage: /campaign draft <theme>')
    ]);
    expect(session.draftCampaign).not.toHaveBeenCalled();
  });
});
