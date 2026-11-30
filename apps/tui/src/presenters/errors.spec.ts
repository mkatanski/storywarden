import { describe, expect, it } from 'vitest';
import { presentNoCharacters, presentUseCaseError } from './errors';
import { CHARACTER_ONBOARDING_MESSAGE } from './messages';

describe('presentUseCaseError', () => {
  it('names the missing system', () => {
    expect(
      presentUseCaseError({ kind: 'system_not_installed', systemId: 'srd', systemVersion: '1.0.0' })
    ).toBe('Installed system not found: srd@1.0.0. Use /systems to list installed systems.');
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

  it('names the campaign without an open session', () => {
    expect(presentUseCaseError({ kind: 'no_open_session', campaignId: 'c-1' })).toBe(
      'Campaign c-1 has no open session.'
    );
  });
});

describe('presentNoCharacters', () => {
  it('words both actions', () => {
    expect(presentNoCharacters('export')).toBe('No characters to export.');
    expect(presentNoCharacters('reload')).toBe('No characters to reload.');
  });
});
