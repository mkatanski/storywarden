import { Command } from '@nestjs/cqrs';

/** A campaign draft as the studio's draft agent writes it. */
export type CampaignDraft = {
  slug: string;
  title: string;
  synopsis: string;
};

/** Where a campaign draft is written, and whose canon it joins. */
export type WriteCampaignDraftInput = {
  /** The folder the draft's own folder is written under. */
  rootDir: string;
  draft: CampaignDraft;
  /**
   * The campaign whose canon the written draft joins as a `campaign_draft`; without one, the
   * draft is only written.
   */
  promoteToCampaignId?: string;
};

/** A written campaign draft: its file, slug and title, and the canon entry it joined, if any. */
export type WrittenCampaignDraft = {
  files: string[];
  slug: string;
  title: string;
  canonEntryId: string | undefined;
  canonPromoted: boolean;
};

/**
 * Write a generated campaign draft to `<rootDir>/<slug>/campaign.md`, and promote it to the canon
 * of the campaign the input names, if it names one.
 */
export class WriteCampaignDraftCommand extends Command<WrittenCampaignDraft> {
  constructor(readonly input: WriteCampaignDraftInput) {
    super();
  }
}
