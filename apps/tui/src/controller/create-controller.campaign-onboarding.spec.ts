import { describe, expect, it } from 'vitest';
import { createTuiController } from './create-controller';
import type { Reply } from './state';
import {
  createFakeCharacters,
  createFakeOnboarding,
  createFakeSession,
  createFakeStorywarden,
  SRD5E_BASIC,
  fakeCampaign
} from '../testing/fake-storywarden';

const CHARACTER_ONBOARDING =
  'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.';
const NO_ACTIVE_SESSION =
  'No active session. Use /campaign create or /campaign resume <campaign-id>.';
const NO_ACTIVE_CAMPAIGN =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';
const OPENING_FAILED_HINT =
  "If the campaign's session keeps failing to open, /campaign end-session campaign-1 ends it " +
  'without a wrap-up, and /campaign resume campaign-1 then starts the next one.';

const system = (text: string): Reply => ({ role: 'system', text });
const gm = (text: string): Reply => ({ role: 'gm', text });

describe('the campaign creation dialog', () => {
  it('guides campaign creation through the first character draft before starting play', async () => {
    const characters = createFakeCharacters({
      draftPrompts: ['Scout or Hedge Mage?', 'Where have they learned their craft?']
    });
    const campaign = fakeCampaign({ name: 'Misty Vale' });
    const session = createFakeSession({ campaign, characters });
    const onboarding = createFakeOnboarding({
      campaign,
      characters,
      session,
      opening: 'GM opening: The campfire gutters in the rain.'
    });
    const storywarden = createFakeStorywarden({ onboarding });
    const controller = createTuiController(storywarden);

    await expect(controller.submit('/campaign create')).resolves.toEqual([
      system(
        'Choose a system by typing <system-id>@<version>. Start with /systems if you need a list.'
      )
    ]);
    await expect(controller.submit('example-fantasy@0.2.0')).resolves.toEqual([
      system('Campaign name?')
    ]);
    await expect(controller.submit('Misty Vale')).resolves.toEqual([
      system('Play mode? (solo, kids, mixed)')
    ]);
    await expect(controller.submit('solo')).resolves.toEqual([system(CHARACTER_ONBOARDING)]);
    expect(storywarden.createCampaign).toHaveBeenCalledWith({
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      name: 'Misty Vale',
      playMode: 'solo'
    });
    await expect(controller.submit('/character create sharp-eyed traveler')).resolves.toEqual([
      system('Scout or Hedge Mage?')
    ]);
    expect(characters.startDraft).toHaveBeenCalledWith('sharp-eyed traveler');
    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('Where have they learned their craft?')
    ]);
    await expect(controller.submit('/character choose Moss-road caravan child')).resolves.toEqual([
      system('Character draft completed: char-1'),
      gm('GM opening: The campfire gutters in the rain.')
    ]);
    expect(onboarding.startSession).toHaveBeenCalledTimes(1);
    expect(controller.getView().phase).toBe('session');
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system('Campaign: campaign-1\nSession: session-1')
    ]);
  });

  it('starts an srd5e-basic campaign from a bundled starter character', async () => {
    const characters = createFakeCharacters();
    const campaign = fakeCampaign({
      name: 'Briarbridge',
      systemModuleId: SRD5E_BASIC.id,
      systemModuleVersion: SRD5E_BASIC.version
    });
    const onboarding = createFakeOnboarding({
      campaign,
      characters,
      opening: 'GM opening: Briarbridge waits.'
    });
    const storywarden = createFakeStorywarden({ onboarding });
    const controller = createTuiController(storywarden);

    await controller.submit('/campaign create');
    await controller.submit('srd5e-basic@1.0.0');
    await controller.submit('Briarbridge');
    await expect(controller.submit('solo')).resolves.toEqual([system(CHARACTER_ONBOARDING)]);
    await expect(controller.submit('/character import ironvale-fighter')).resolves.toEqual([
      system('Character imported: char-1'),
      gm('GM opening: Briarbridge waits.')
    ]);
    expect(storywarden.createCampaign).toHaveBeenCalledWith({
      systemId: 'srd5e-basic',
      systemVersion: '1.0.0',
      name: 'Briarbridge',
      playMode: 'solo'
    });
    expect(characters.importTemplate).toHaveBeenCalledWith('ironvale-fighter');
  });

  it('answers the system step with the expected format and checks installed systems', async () => {
    const storywarden = createFakeStorywarden();
    const controller = createTuiController(storywarden);

    await controller.submit('/campaign create');

    await expect(controller.submit('example-fantasy')).resolves.toEqual([
      system('Enter the system as <system-id>@<version>.')
    ]);
    await expect(controller.submit('a@b@c')).resolves.toEqual([
      system('Enter the system as <system-id>@<version>.')
    ]);
    await expect(controller.submit('  nope@9.9.9  ')).resolves.toEqual([
      system('Installed system not found: nope@9.9.9. Use /systems to list installed systems.')
    ]);
    expect(controller.getView().phase).toBe('campaign_create:system');
    expect(storywarden.createCampaign).not.toHaveBeenCalled();
  });

  it('keeps the name and play-mode steps until the answer is valid', async () => {
    const controller = createTuiController(createFakeStorywarden());

    await controller.submit('/campaign create');
    await controller.submit('example-fantasy@0.2.0');

    await expect(controller.submit('   ')).resolves.toEqual([
      system('Campaign name cannot be empty.')
    ]);
    expect(controller.getView().phase).toBe('campaign_create:name');
    await controller.submit('  Misty Vale  ');
    await expect(controller.submit('party')).resolves.toEqual([
      system('Play mode must be one of: solo, kids, mixed.')
    ]);
    expect(controller.getView().phase).toBe('campaign_create:play_mode');
    await expect(controller.submit(' kids ')).resolves.toEqual([system(CHARACTER_ONBOARDING)]);
    expect(controller.getView()).toMatchObject({
      phase: 'campaign_create:character',
      activeCampaign: { id: 'campaign-1', name: 'Misty Vale' },
      playMode: 'kids'
    });
  });

  it('shows a createCampaign error and stays on the play-mode step', async () => {
    const storywarden = createFakeStorywarden();
    const controller = createTuiController(storywarden);

    storywarden.createCampaign.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'system_not_installed', systemId: 'example-fantasy', systemVersion: '0.2.0' }
    });
    await controller.submit('/campaign create');
    await controller.submit('example-fantasy@0.2.0');
    await controller.submit('Misty Vale');

    await expect(controller.submit('solo')).resolves.toEqual([
      system(
        'Installed system not found: example-fantasy@0.2.0. Use /systems to list installed systems.'
      )
    ]);
    expect(controller.getView().phase).toBe('campaign_create:play_mode');
    await expect(controller.submit('solo')).resolves.toEqual([system(CHARACTER_ONBOARDING)]);
  });

  it('lets /systems and /campaign through during the dialog and blocks other slash commands', async () => {
    const storywarden = createFakeStorywarden();
    const controller = createTuiController(storywarden);

    await controller.submit('/campaign create');

    await expect(controller.submit('/systems')).resolves.toEqual([
      system(
        'Example Fantasy (example-fantasy@0.2.0) | default=en | locales=en\n5e SRD Basic (srd5e-basic@1.0.0) | default=en | locales=en, pl'
      )
    ]);
    await expect(controller.submit('/campaign create')).resolves.toEqual([
      system('Campaign onboarding is already in progress.')
    ]);
    await expect(controller.submit('/campaign resume campaign-1')).resolves.toEqual([
      system('Campaign onboarding is already in progress.')
    ]);
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);
    await controller.submit('example-fantasy@0.2.0');
    await expect(controller.submit('/character import apprentice-scout')).resolves.toEqual([
      system(NO_ACTIVE_SESSION)
    ]);
    expect(controller.getView().phase).toBe('campaign_create:name');
    expect(storywarden.resumeCampaign).not.toHaveBeenCalled();
  });
});

describe('character onboarding', () => {
  async function onboardingController(characters = createFakeCharacters()) {
    const onboarding = createFakeOnboarding({ characters, opening: 'GM opening: The road waits.' });
    const storywarden = createFakeStorywarden({
      resumable: { 'campaign-1': { kind: 'onboarding', onboarding } }
    });
    const controller = createTuiController(storywarden);

    await controller.submit('/campaign resume campaign-1');

    return { controller, onboarding, characters, storywarden };
  }

  it('routes campaign resume back into onboarding when the campaign has no playable characters', async () => {
    const onboarding = createFakeOnboarding({ opening: 'GM opening: The road waits.' });
    const storywarden = createFakeStorywarden({
      resumable: { 'campaign-1': { kind: 'onboarding', onboarding } }
    });
    const controller = createTuiController(storywarden);

    await expect(controller.submit('/campaign resume campaign-1')).resolves.toEqual([
      system(CHARACTER_ONBOARDING)
    ]);
    expect(storywarden.resumeCampaign).toHaveBeenCalledWith('campaign-1');
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system('Campaign: campaign-1\nSession: none')
    ]);
    await expect(controller.submit('/character import apprentice-scout')).resolves.toEqual([
      system('Character imported: char-1'),
      gm('GM opening: The road waits.')
    ]);
    expect(controller.getView().phase).toBe('session');
  });

  it('answers the onboarding usage lines and hints without calling the use cases', async () => {
    const { controller, characters } = await onboardingController();

    await expect(controller.submit('/character')).resolves.toEqual([
      system('Usage: /character <import|create|choose>')
    ]);
    await expect(controller.submit('/character list')).resolves.toEqual([
      system('Usage: /character <import|create|choose>')
    ]);
    await expect(controller.submit('/character import')).resolves.toEqual([
      system('Usage: /character import <template-id>')
    ]);
    await expect(controller.submit('/character create')).resolves.toEqual([
      system('Usage: /character create <prompt>')
    ]);
    await expect(controller.submit('/character choose')).resolves.toEqual([
      system('No active character draft.')
    ]);
    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('No active character draft.')
    ]);
    await expect(controller.submit('look around')).resolves.toEqual([system(CHARACTER_ONBOARDING)]);
    await expect(controller.submit('/rules stealth')).resolves.toEqual([system(NO_ACTIVE_SESSION)]);
    expect(characters.importTemplate).not.toHaveBeenCalled();
    expect(characters.startDraft).not.toHaveBeenCalled();
    expect(controller.getView().phase).toBe('campaign_create:character');
  });

  it('hints at /character choose and its usage while a draft is active', async () => {
    const { controller, characters } = await onboardingController();

    await controller.submit('/character create sharp-eyed traveler');

    await expect(controller.submit('look around')).resolves.toEqual([
      system('Use /character choose <value> to continue the active character draft.')
    ]);
    await expect(controller.submit('/character choose')).resolves.toEqual([
      system('Usage: /character choose <option-id>')
    ]);
    expect(characters.choose).not.toHaveBeenCalled();
  });

  it('answers the session-only commands during onboarding as outside a session', async () => {
    const { controller } = await onboardingController();

    await expect(controller.submit('/campaign draft misty vale')).resolves.toEqual([
      system('No active session.')
    ]);
    // Without a live session, it ends the onboarding campaign's open session, which it has none of.
    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('Campaign campaign-1 has no open session.')
    ]);
    await expect(controller.submit('/campaign create')).resolves.toEqual([
      system('Campaign onboarding is already in progress.')
    ]);
  });

  it('keeps onboarding when startSession reports no playable character', async () => {
    const { controller, onboarding } = await onboardingController();

    onboarding.startSession.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'no_playable_character', campaignId: 'campaign-1' }
    });

    await expect(controller.submit('/character import apprentice-scout')).resolves.toEqual([
      system('Character imported: char-1'),
      system(CHARACTER_ONBOARDING)
    ]);
    expect(controller.getView().phase).toBe('campaign_create:character');
  });

  it('returns to idle with the character reply, an Error and the command that ends the session when the opening after onboarding fails', async () => {
    const { controller, onboarding, storywarden } = await onboardingController();

    onboarding.startSession.mockRejectedValueOnce(new Error('opening failed'));

    await expect(controller.submit('/character import apprentice-scout')).resolves.toEqual([
      system('Character imported: char-1'),
      system('Error: opening failed'),
      system(OPENING_FAILED_HINT)
    ]);
    expect(controller.getView()).toEqual({
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    });
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);
    await expect(controller.submit('look around')).resolves.toEqual([system(NO_ACTIVE_SESSION)]);

    storywarden.resumeCampaign.mockRejectedValueOnce(new Error('opening failed'));

    await expect(controller.submit('/campaign resume campaign-1')).resolves.toEqual([
      system('Error: opening failed'),
      system(OPENING_FAILED_HINT)
    ]);
    expect(controller.getView().phase).toBe('idle');
  });

  it("ends the onboarding campaign's open session without a wrap-up, and stays in onboarding", async () => {
    const characters = createFakeCharacters();
    const onboarding = createFakeOnboarding({ characters });
    const storywarden = createFakeStorywarden({
      onboarding,
      openSessions: { 'campaign-1': { id: 'session-1', title: 'Session 1' } }
    });
    const controller = createTuiController(storywarden);
    await controller.submit('/campaign create');
    await controller.submit('example-fantasy@0.2.0');
    await controller.submit('Misty Vale');
    await controller.submit('solo');

    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('Session 1 ended without a wrap-up.')
    ]);
    expect(storywarden.endSessionWithoutWrapUp).toHaveBeenCalledWith('campaign-1');
    expect(controller.getView().phase).toBe('campaign_create:character');
    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('Campaign campaign-1 has no open session.')
    ]);
  });

  it('starts the session only after an action that added a character', async () => {
    // The campaign already has a playable character, so only the action decides: a usage line, an
    // error, a started draft or a draft step starts nothing.
    const characters = createFakeCharacters({
      characters: [{ id: 'char-1', kind: 'pc', displayName: 'Mira', summary: ['Scout'] }],
      draftPrompts: ['Scout or Hedge Mage?', 'Origin?']
    });
    const { controller, onboarding } = await onboardingController(characters);

    await expect(controller.submit('/character import')).resolves.toEqual([
      system('Usage: /character import <template-id>')
    ]);
    await expect(controller.submit('/character create')).resolves.toEqual([
      system('Usage: /character create <prompt>')
    ]);
    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('No active character draft.')
    ]);
    await expect(controller.submit('/character create sharp-eyed traveler')).resolves.toEqual([
      system('Scout or Hedge Mage?')
    ]);
    await expect(controller.submit('/character choose')).resolves.toEqual([
      system('Usage: /character choose <option-id>')
    ]);
    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('Origin?')
    ]);
    expect(onboarding.startSession).not.toHaveBeenCalled();
    expect(controller.getView().phase).toBe('campaign_create:character');

    await expect(controller.submit('/character choose Moss-road caravan child')).resolves.toEqual([
      system('Character draft completed: char-2'),
      gm('GM opening: The road waits.')
    ]);
    expect(onboarding.startSession).toHaveBeenCalledTimes(1);
    expect(controller.getView().phase).toBe('session');
  });
});
