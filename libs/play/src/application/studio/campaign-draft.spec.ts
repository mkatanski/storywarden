import { describe, expect, it } from 'vitest';
import { acceptCampaignDraft } from './campaign-draft';
import { NoCampaignDraftError } from './no-campaign-draft.error';

describe('acceptCampaignDraft', () => {
  it('keeps the title and synopsis as written and slugs the title', () => {
    expect(
      acceptCampaignDraft({
        title: 'The Bell of Tides',
        synopsis: 'A drowned bell rings beneath the harbour.'
      })
    ).toEqual({
      slug: 'the-bell-of-tides',
      title: 'The Bell of Tides',
      synopsis: 'A drowned bell rings beneath the harbour.'
    });
  });

  it('drops fields the draft schema does not name', () => {
    expect(acceptCampaignDraft({ title: 'Ash', synopsis: 'Embers.', hooks: ['x'] })).toEqual({
      slug: 'ash',
      title: 'Ash',
      synopsis: 'Embers.'
    });
  });

  it.each([
    { title: '  The Bell -- of Tides!  ', slug: 'the-bell-of-tides' },
    { title: '???', slug: 'campaign-draft' },
    { title: 'a'.repeat(70), slug: 'a'.repeat(64) }
  ])('slugs $title as $slug', ({ title, slug }) => {
    expect(acceptCampaignDraft({ title, synopsis: 'x' }).slug).toBe(slug);
  });

  it.each<{ submission: string; draft: unknown }>([
    { submission: 'text that is not a draft', draft: 'The Bell of Tides' },
    { submission: 'nothing', draft: undefined },
    { submission: 'null', draft: null },
    { submission: 'a list', draft: [{ title: 'The Bell of Tides', synopsis: 'x' }] },
    { submission: 'a draft without a synopsis', draft: { title: 'The Bell of Tides' } },
    { submission: 'a number as the title', draft: { title: 7, synopsis: 'x' } },
    { submission: 'an empty title', draft: { title: '', synopsis: 'x' } },
    { submission: 'a blank title and synopsis', draft: { title: ' ', synopsis: '\n\t' } }
  ])('refuses $submission with the one no-draft error', ({ draft }) => {
    expect(() => acceptCampaignDraft(draft)).toThrow(NoCampaignDraftError);
    expect(() => acceptCampaignDraft(draft)).toThrow(/^Campaign studio did not return a draft$/);
  });

  it('keeps what was wrong with a refused draft as the cause', () => {
    const refusal = captureError(() =>
      acceptCampaignDraft({ title: ' ', synopsis: 'A ruined abbey.' })
    );

    expect(refusal.cause).toMatchObject({
      issues: [expect.objectContaining({ path: ['title'], message: 'must not be blank' })]
    });
  });
});

function captureError(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }

  throw new Error('Expected the call to throw an Error');
}
