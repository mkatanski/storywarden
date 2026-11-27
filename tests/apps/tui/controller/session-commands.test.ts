import { describe, expect, it } from 'vitest';
import { createTuiController } from '#apps/tui/controller/create-controller.js';
import type { Reply } from '#apps/tui/controller/state.js';
import { presentTurnExplanation } from '#apps/tui/presenters/audit.js';
import { presentPolicyDiff, presentPolicyShown } from '#apps/tui/presenters/session.js';
import {
  ACTIVE_POLICY,
  createFakeCharacters,
  createFakeSession,
  createFakeStorywarden,
  type FakeSession
} from './fake-storywarden.js';

const POLICY_USAGE =
  'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>';

const system = (text: string): Reply => ({ role: 'system', text });
const gm = (text: string): Reply => ({ role: 'gm', text });

async function sessionController(session: FakeSession = createFakeSession()) {
  const storywarden = createFakeStorywarden({
    resumable: { 'campaign-1': { kind: 'session', session, opening: { text: 'Opening.' } } }
  });
  const controller = createTuiController(storywarden);

  await controller.submit('/campaign resume campaign-1');

  return { controller, storywarden, session };
}

describe('the TUI controller in a session', () => {
  it('sends free text and unknown slash commands to runGmTurn as gm replies', async () => {
    const { controller, session } = await sessionController();

    await expect(controller.submit('I search the altar.')).resolves.toEqual([
      gm('GM: I search the altar.')
    ]);
    await expect(controller.submit('/dance  wildly')).resolves.toEqual([gm('GM: /dance  wildly')]);
    expect(session.runGmTurn.mock.calls).toEqual([['I search the altar.'], ['/dance  wildly']]);
  });

  it('shows rules, policy and audit results as system replies in a session', async () => {
    const { controller, session } = await sessionController();

    await expect(controller.submit('/rules grapple')).resolves.toEqual([
      system('Rule: Grappling (grapple)')
    ]);
    session.searchRules.mockReturnValueOnce(null);
    await expect(controller.submit('/rules nothing')).resolves.toEqual([system('Rule: not found')]);
    await expect(controller.submit('/policy show')).resolves.toEqual([
      system(presentPolicyShown(ACTIVE_POLICY))
    ]);
    await expect(controller.submit('/policy diff 1 2')).resolves.toEqual([
      system(presentPolicyDiff(1, 2, [{ path: 'tone.npcWarmth', from: 'neutral', to: 'warm' }]))
    ]);
    expect(session.policy.diff).toHaveBeenCalledWith(1, 2);
    await expect(controller.submit('/policy set tone.npcWarmth warm')).resolves.toEqual([
      system('Policy draft created: v3')
    ]);
    await expect(controller.submit('/policy activate 3')).resolves.toEqual([
      system('Policy v3 activated for the next turn.')
    ]);
    expect(session.policy.activate).toHaveBeenCalledWith(3);
    await expect(controller.submit('/audit')).resolves.toEqual([
      system('Audit: no hidden mechanics recorded yet.')
    ]);
    await expect(controller.submit('/explain-turn')).resolves.toEqual([
      system('Explain turn: no recorded turn found.')
    ]);
    await expect(controller.submit('/checkpoint before the vault')).resolves.toEqual([
      system('Checkpoint saved: before the vault')
    ]);
    expect(session.saveCheckpoint).toHaveBeenCalledWith('before the vault');
    expect(session.runGmTurn).not.toHaveBeenCalled();
  });

  it('prints recorded audit entries and the explanation of a selected turn', async () => {
    const { controller, session } = await sessionController();
    const entry = {
      eventId: 4,
      kind: 'policy_activated',
      payload: { version: 2 },
      visibility: 'owner_audit' as const,
      turnId: null,
      policyVersionId: null
    };
    const dossier = {
      turnId: 'turn-7',
      sequence: 7,
      policyVersionId: 1,
      currentActivePolicyVersion: 2,
      playerInputEventId: 10,
      gmResponseEventId: 11,
      explanations: []
    };

    session.getAudit.mockReturnValueOnce([entry]);
    session.explainTurn.mockReturnValueOnce(dossier);

    await expect(controller.submit('/audit')).resolves.toEqual([
      system(
        `Audit: ${JSON.stringify([{ kind: entry.kind, payload: entry.payload, visibility: entry.visibility }], null, 2)}`
      )
    ]);
    await expect(controller.submit('/explain-turn turn-7 extra')).resolves.toEqual([
      system(presentTurnExplanation(dossier))
    ]);
    expect(session.explainTurn.mock.calls).toEqual([['turn-7']]);
  });

  it('uses the latest turn when /explain-turn has no argument', async () => {
    const { controller, session } = await sessionController();

    await controller.submit('/explain-turn');

    expect(session.explainTurn).toHaveBeenCalledWith('latest');
  });

  it('answers the session usage lines without calling the use cases', async () => {
    const { controller, session } = await sessionController();

    await expect(controller.submit('/rules')).resolves.toEqual([system('Usage: /rules <query>')]);
    await expect(controller.submit('/checkpoint')).resolves.toEqual([
      system('Usage: /checkpoint <label>')
    ]);
    await expect(controller.submit('/policy')).resolves.toEqual([system(POLICY_USAGE)]);
    await expect(controller.submit('/policy reset')).resolves.toEqual([system(POLICY_USAGE)]);
    await expect(controller.submit('/policy set tone.npcWarmth')).resolves.toEqual([
      system(POLICY_USAGE)
    ]);
    await expect(controller.submit('/policy activate next')).resolves.toEqual([
      system(POLICY_USAGE)
    ]);
    await expect(controller.submit('/character')).resolves.toEqual([
      system('Usage: /character <list|import|create|choose|export|reload>')
    ]);
    await expect(controller.submit('/character import')).resolves.toEqual([
      system('Usage: /character import <template-id>')
    ]);
    await expect(controller.submit('/character create')).resolves.toEqual([
      system('Usage: /character create <prompt>')
    ]);
    expect(session.searchRules).not.toHaveBeenCalled();
    expect(session.saveCheckpoint).not.toHaveBeenCalled();
    expect(session.policy.set).not.toHaveBeenCalled();
    expect(session.policy.activate).not.toHaveBeenCalled();
    expect(session.characters.importTemplate).not.toHaveBeenCalled();
    expect(session.characters.startDraft).not.toHaveBeenCalled();
    expect(session.runGmTurn).not.toHaveBeenCalled();
  });

  it('answers the usage line for policy diff with non-integer versions without calling the use case', async () => {
    const { controller, session } = await sessionController();

    await expect(controller.submit('/policy diff 1 latest')).resolves.toEqual([
      system(POLICY_USAGE)
    ]);
    await expect(controller.submit('/policy diff 1.5 2')).resolves.toEqual([system(POLICY_USAGE)]);
    await expect(controller.submit('/policy diff 1')).resolves.toEqual([system(POLICY_USAGE)]);
    expect(session.policy.diff).not.toHaveBeenCalled();
  });

  it('runs the full set of character commands as system replies', async () => {
    const characters = createFakeCharacters({
      characters: [
        { id: 'char-1', kind: 'pc', displayName: 'Mira', summary: ['Scout', 'Level 1'] }
      ],
      draftPrompts: ['Scout or Hedge Mage?', 'Origin?']
    });
    const { controller } = await sessionController(createFakeSession({ characters }));

    await expect(controller.submit('/character list')).resolves.toEqual([
      system('Mira: Scout | Level 1')
    ]);
    await expect(controller.submit('/character export')).resolves.toEqual([
      system('Character exported: /data/char-1.yaml')
    ]);
    await expect(controller.submit('/character reload')).resolves.toEqual([
      system('Character reloaded: Mira')
    ]);
    await expect(controller.submit('/character import apprentice-scout')).resolves.toEqual([
      system('Character imported: char-2')
    ]);
    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('No active character draft.')
    ]);
    await expect(controller.submit('/character create quiet ranger')).resolves.toEqual([
      system('Scout or Hedge Mage?')
    ]);
    await expect(controller.submit('/character choose')).resolves.toEqual([
      system('Usage: /character choose <option-id>')
    ]);
    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('Origin?')
    ]);
    await expect(controller.submit('/character choose river town')).resolves.toEqual([
      system('Character draft completed: char-3')
    ]);
    expect(controller.getView().phase).toBe('session');
  });

  it('says Character draft continued. when a continued draft has no prompt', async () => {
    const characters = createFakeCharacters({ draftPrompts: ['Scout or Hedge Mage?', null] });
    const { controller } = await sessionController(createFakeSession({ characters }));

    await controller.submit('/character create quiet ranger');

    await expect(controller.submit('/character choose scout')).resolves.toEqual([
      system('Character draft continued.')
    ]);
  });

  it('reports no characters to export or reload', async () => {
    const characters = createFakeCharacters();
    const { controller } = await sessionController(createFakeSession({ characters }));

    await expect(controller.submit('/character list')).resolves.toEqual([
      system('No characters in campaign.')
    ]);
    await expect(controller.submit('/character export')).resolves.toEqual([
      system('No characters to export.')
    ]);
    await expect(controller.submit('/character reload')).resolves.toEqual([
      system('No characters to reload.')
    ]);
  });

  it('joins multi-word arguments with single spaces', async () => {
    const characters = createFakeCharacters({ draftPrompts: ['Origin?'] });
    const { controller, session } = await sessionController(createFakeSession({ characters }));

    await controller.submit('/character create  sharp-eyed   traveler ');
    await controller.submit('/character choose Moss-road   caravan child');
    await controller.submit('/campaign draft misty   vale');
    await controller.submit('/policy set a.b some    value');
    await controller.submit('/rules  hidden   doors');
    await controller.submit('/character import starter  scout');

    expect(characters.startDraft).toHaveBeenCalledWith('sharp-eyed traveler');
    expect(characters.choose).toHaveBeenCalledWith('Moss-road caravan child');
    expect(session.draftCampaign).toHaveBeenCalledWith('misty vale');
    expect(session.policy.set).toHaveBeenCalledWith('a.b', 'some value');
    expect(session.searchRules).toHaveBeenCalledWith('hidden doors');
    expect(characters.importTemplate).toHaveBeenCalledWith('starter scout');
  });

  it('answers one Error reply and keeps the state when a use case throws', async () => {
    const { controller, session } = await sessionController();

    session.runGmTurn.mockRejectedValueOnce(new Error('gm offline'));
    await expect(controller.submit('look around')).resolves.toEqual([system('Error: gm offline')]);
    expect(controller.getView().phase).toBe('session');

    session.end.mockRejectedValueOnce(new Error('database closed'));
    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      system('Error: database closed')
    ]);
    expect(controller.getView().phase).toBe('session');

    session.policy.show.mockImplementationOnce(() => {
      throw new Error('policy file missing');
    });
    await expect(controller.submit('/policy show')).resolves.toEqual([
      system('Error: policy file missing')
    ]);
    await expect(controller.submit('look around')).resolves.toEqual([gm('GM: look around')]);

    const storywarden = createFakeStorywarden();
    const failing = createTuiController(storywarden);

    storywarden.createCampaign.mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await failing.submit('/campaign create');
    await failing.submit('example-fantasy@0.2.0');
    await failing.submit('Misty Vale');
    await expect(failing.submit('solo')).resolves.toEqual([system('Error: disk full')]);
    expect(failing.getView().phase).toBe('campaign_create:play_mode');
  });
});
