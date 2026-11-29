import { z } from 'zod';
import type { CampaignDraft } from '@storywarden/campaigns';
import { NoCampaignDraftError } from './no-campaign-draft.error';

const notBlank = (text: string) => text.trim().length > 0;
const notBlankText = () => z.string().min(1).refine(notBlank, { error: 'must not be blank' });

/**
 * A campaign draft as a model writes it: a title and a short synopsis. Every model sees its JSON
 * Schema, which keeps `minLength` but leaves the blank check out, because JSON Schema has no
 * refinements; a submission must pass both.
 */
export const campaignDraftSchema = z.object({
  title: notBlankText(),
  synopsis: notBlankText()
});

function slugifyTitle(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return slug || 'campaign-draft';
}

/**
 * Checks what a model submitted as a campaign draft against `campaignDraftSchema`, and names the
 * draft's folder after its title. Whatever is wrong with a submission, it is no draft.
 */
export function acceptCampaignDraft(submission: unknown): CampaignDraft {
  const parsed = campaignDraftSchema.safeParse(submission);

  if (!parsed.success) {
    throw new NoCampaignDraftError({ cause: parsed.error });
  }

  const { title, synopsis } = parsed.data;

  return { slug: slugifyTitle(title), title, synopsis };
}
