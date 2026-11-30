import { describe, expect, it } from 'vitest';
import { createTuiController } from './create-controller';
import type { CommandSuggestion } from '../commands/catalog';
import {
  createFakeCharacters,
  createFakeOnboarding,
  createFakeSession,
  createFakeStorywarden,
  fakeCampaign
} from '../testing/fake-storywarden';

const IDLE_COMMANDS = [
  'systems',
  'campaign list',
  'campaign create',
  'campaign resume',
  'campaign end-session',
  'quit'
].sort();
const CREATE_SYSTEM_COMMANDS = ['systems', 'quit'].sort();
const CREATE_NAME_COMMANDS = ['quit'].sort();
const CREATE_PLAY_MODE_COMMANDS = ['quit'].sort();
const CREATE_CHARACTER_COMMANDS = [
  'character create',
  'character import',
  'character choose',
  'campaign end-session',
  'quit'
].sort();
const SESSION_COMMANDS = [
  'systems',
  'campaign status',
  'campaign end-session',
  'campaign draft',
  'character list',
  'character import',
  'character create',
  'character choose',
  'character export',
  'character reload',
  'rules',
  'checkpoint',
  'policy show',
  'policy diff',
  'policy set',
  'policy activate',
  'audit',
  'explain-turn',
  'quit'
].sort();

function commandNames(suggestions: CommandSuggestion[]): string[] {
  for (const entry of suggestions) {
    expect(typeof entry.name).toBe('string');
    expect(typeof entry.summary).toBe('string');

    if (entry.argsHint !== undefined) {
      expect(typeof entry.argsHint).toBe('string');
    }
  }

  return suggestions.map((entry) => entry.name).sort();
}

describe('the TUI controller header view', () => {
  it('reports phase transitions through onboarding, into session, and back to idle', async () => {
    const characters = createFakeCharacters();
    const campaign = fakeCampaign({ name: 'Misty Vale', playMode: 'mixed' });
    const session = createFakeSession({
      campaign,
      characters,
      session: { id: 'session-1', title: 'Session 1' }
    });
    const onboarding = createFakeOnboarding({ campaign, characters, session });
    const controller = createTuiController(createFakeStorywarden({ onboarding }));

    // 1. initial state
    expect(controller.getView()).toEqual({
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(IDLE_COMMANDS);

    // 2. /campaign create -> campaign_create:system
    await controller.submit('/campaign create');
    expect(controller.getView()).toEqual({
      phase: 'campaign_create:system',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: 'system'
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(CREATE_SYSTEM_COMMANDS);

    // 3. pick a system -> campaign_create:name
    await controller.submit('example-fantasy@0.2.0');
    expect(controller.getView()).toEqual({
      phase: 'campaign_create:name',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: { id: 'example-fantasy', version: '0.2.0' },
      playMode: undefined,
      onboardingStep: 'name'
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(CREATE_NAME_COMMANDS);

    // 4. name the campaign -> campaign_create:play_mode
    await controller.submit('Misty Vale');
    expect(controller.getView()).toEqual({
      phase: 'campaign_create:play_mode',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: { id: 'example-fantasy', version: '0.2.0' },
      playMode: undefined,
      onboardingStep: 'play_mode'
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(CREATE_PLAY_MODE_COMMANDS);

    // 5. pick play mode -> campaign_create:character, the campaign in the header
    await controller.submit('mixed');
    expect(controller.getView()).toEqual({
      phase: 'campaign_create:character',
      activeCampaign: { id: 'campaign-1', name: 'Misty Vale' },
      activeSession: undefined,
      systemModule: { id: 'example-fantasy', version: '0.2.0' },
      playMode: 'mixed',
      onboardingStep: 'character'
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(CREATE_CHARACTER_COMMANDS);

    // 6. import a character -> session phase, the session in the header
    await controller.submit('/character import apprentice-scout');
    expect(controller.getView()).toEqual({
      phase: 'session',
      activeCampaign: { id: 'campaign-1', name: 'Misty Vale' },
      activeSession: { id: 'session-1', title: 'Session 1' },
      systemModule: { id: 'example-fantasy', version: '0.2.0' },
      playMode: 'mixed',
      onboardingStep: undefined
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(SESSION_COMMANDS);

    // 7. end the session -> idle, nothing in the header
    await controller.submit('/campaign end-session');
    expect(controller.getView()).toEqual({
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    });
    expect(commandNames(controller.getAvailableCommands())).toEqual(IDLE_COMMANDS);
  });
});
