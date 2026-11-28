import { describe, expect, it } from 'vitest';
import { presentNoCharacters, presentUseCaseError } from '#apps/tui/presenters/errors.js';
import { CHARACTER_ONBOARDING_MESSAGE } from '#apps/tui/presenters/messages.js';

describe('presentUseCaseError', () => {
  it('names the missing system', () => {
    expect(
      presentUseCaseError({ kind: 'system_not_installed', systemId: 'dnd', systemVersion: '1.0.0' })
    ).toBe('Installed system not found: dnd@1.0.0. Use /systems to list installed systems.');
  });

  it('rejects an empty campaign name', () => {
    expect(presentUseCaseError({ kind: 'empty_campaign_name' })).toBe(
      'Campaign name cannot be empty.'
    );
  });

  it('names the missing campaign', () => {
    expect(presentUseCaseError({ kind: 'campaign_not_found', campaignId: 'c-1' })).toBe(
      'Campaign not found: c-1'
    );
  });

  it('asks for a first playable character', () => {
    expect(presentUseCaseError({ kind: 'no_playable_character', campaignId: 'c-1' })).toBe(
      CHARACTER_ONBOARDING_MESSAGE
    );
  });

  it('reports a missing draft', () => {
    expect(presentUseCaseError({ kind: 'no_active_draft' })).toBe('No active character draft.');
  });
});

describe('presentNoCharacters', () => {
  it('words both actions', () => {
    expect(presentNoCharacters('export')).toBe('No characters to export.');
    expect(presentNoCharacters('reload')).toBe('No characters to reload.');
  });
});
