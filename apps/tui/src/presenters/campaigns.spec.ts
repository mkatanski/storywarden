import { describe, expect, it } from 'vitest';
import {
  presentCampaignDrafted,
  presentCampaigns,
  presentCampaignStatus,
  presentSessionEnd,
  presentSessionEndedWithoutWrapUp,
  presentSystems
} from './campaigns';

describe('presentSystems', () => {
  it('reports no systems', () => {
    expect(presentSystems([])).toBe('No installed systems.');
  });

  it('lists one line per system', () => {
    expect(
      presentSystems([
        {
          id: 'a',
          version: '1.0.0',
          displayName: 'Alpha',
          defaultLocale: 'en',
          supportedLocales: ['en', 'pl']
        },
        {
          id: 'b',
          version: '2.0.0',
          displayName: 'Beta',
          defaultLocale: 'pl',
          supportedLocales: ['pl']
        }
      ])
    ).toBe(
      'Alpha (a@1.0.0) | default=en | locales=en, pl\nBeta (b@2.0.0) | default=pl | locales=pl'
    );
  });
});

describe('presentCampaigns', () => {
  it('reports no campaigns', () => {
    expect(presentCampaigns([])).toBe('No campaigns.');
  });

  it('shows the latest session or none', () => {
    const base = {
      systemModuleId: 'sys',
      systemModuleVersion: '1.0.0',
      playMode: 'solo' as const
    };

    expect(
      presentCampaigns([
        {
          ...base,
          id: 'c-1',
          name: 'Ashfall',
          latestSession: { title: 'Session 1', status: 'open' }
        },
        { ...base, id: 'c-2', name: 'Emberfall', latestSession: null }
      ])
    ).toBe(
      'Ashfall (c-1) | sys@1.0.0 | play=solo | latest-session=Session 1 [open]\nEmberfall (c-2) | sys@1.0.0 | play=solo | latest-session=none'
    );
  });
});

describe('presentCampaignStatus', () => {
  it('shows the session id', () => {
    expect(presentCampaignStatus('c-1', 's-1')).toBe('Campaign: c-1\nSession: s-1');
  });

  it('shows none without a session', () => {
    expect(presentCampaignStatus('c-1', null)).toBe('Campaign: c-1\nSession: none');
  });
});

describe('presentSessionEnd', () => {
  it('splits the GM wrap-up from the system reply', () => {
    expect(presentSessionEnd({ kind: 'wrapped_up', wrapUp: { text: 'Farewell.' } })).toEqual({
      gm: 'Farewell.',
      system: 'Session ended.'
    });
  });

  it('reports a session another handle ended as ended, with no wrap-up', () => {
    expect(presentSessionEnd({ kind: 'already_ended' })).toEqual({
      gm: null,
      system: 'Session ended.'
    });
  });

  it('leaves out a blank wrap-up so only the system reply remains', () => {
    expect(presentSessionEnd({ kind: 'wrapped_up', wrapUp: { text: '' } })).toEqual({
      gm: null,
      system: 'Session ended.'
    });
    expect(presentSessionEnd({ kind: 'wrapped_up', wrapUp: { text: '  \n ' } })).toEqual({
      gm: null,
      system: 'Session ended.'
    });
  });

  it('folds a failed wrap-up into one system reply', () => {
    expect(presentSessionEnd({ kind: 'wrap_up_failed', message: 'boom' })).toEqual({
      gm: null,
      system: 'GM wrap-up failed: boom\n\nSession ended.'
    });
  });
});

describe('presentSessionEndedWithoutWrapUp', () => {
  it('names the session that ended', () => {
    expect(presentSessionEndedWithoutWrapUp({ id: 's-1', title: 'Session 2' })).toBe(
      'Session 2 ended without a wrap-up.'
    );
  });
});

describe('presentCampaignDrafted', () => {
  it('names the drafted campaign', () => {
    expect(
      presentCampaignDrafted({
        title: 'The Bell',
        slug: 'the-bell',
        files: [],
        canonPromoted: false
      })
    ).toBe('Campaign drafted: The Bell');
  });
});
