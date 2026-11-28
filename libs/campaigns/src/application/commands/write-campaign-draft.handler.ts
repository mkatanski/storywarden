import fs from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { PlayMode } from '../domain/play-mode.types';
import {
  isPathInside,
  PathEscapeError,
  resolveContainedRealPath
} from '@storywarden/core/filesystem';
import { CanonRepository } from './ports/canon.repository';

/** A campaign draft as its generator writes it. */
export type CampaignDraft = {
  slug: string;
  title: string;
  synopsis: string;
};

/** Writes a campaign draft for a theme; play passes its draft agent. */
export type GenerateCampaignDraft = (input: {
  theme: string;
  playMode: PlayMode;
}) => Promise<CampaignDraft>;

/** What `StudioService.generateCampaign` drafts, where it writes it, and whose canon it joins. */
export type GenerateCampaignInput = {
  /** The folder the draft's own folder is written under. */
  rootDir: string;
  theme: string;
  playMode: PlayMode;
  generateDraft: GenerateCampaignDraft;
  /**
   * The campaign whose canon the written draft joins as a `campaign_draft`; without one, the
   * draft is only written.
   */
  promoteToCampaignId?: string;
};

/** A written campaign draft: its file, slug and title, and the canon entry it joined, if any. */
export type GeneratedCampaign = {
  files: string[];
  slug: string;
  title: string;
  canonEntryId: string | undefined;
  canonPromoted: boolean;
};

const CAMPAIGN_PATH_ESCAPE_MESSAGE = 'Generated campaign path must stay under rootDir';

function assertValidSlug(slug: string): string {
  if (!/^[a-zA-Z0-9-]+$/.test(slug)) {
    throw new Error('Generated campaign slug must be a single safe path segment');
  }

  return slug;
}

/**
 * Writes a generated campaign draft to `<rootDir>/<slug>/campaign.md`, then promotes it to the
 * canon of the campaign the call names, if it names one. A failed promotion removes the written
 * draft again.
 */
@Injectable()
export class StudioService {
  constructor(private readonly canon: CanonRepository) {}

  async generateCampaign(input: GenerateCampaignInput): Promise<GeneratedCampaign> {
    const draft = await input.generateDraft({ theme: input.theme, playMode: input.playMode });
    const rootDir = path.resolve(input.rootDir);
    const slug = assertValidSlug(draft.slug);
    const dir = path.resolve(rootDir, slug);
    const file = path.join(dir, 'campaign.md');

    if (dir === rootDir || !isPathInside(rootDir, dir)) {
      throw new PathEscapeError(CAMPAIGN_PATH_ESCAPE_MESSAGE);
    }

    await fs.mkdir(dir, { recursive: true });
    // The draft directory may already exist as a symlink; refuse one that leads outside rootDir.
    resolveContainedRealPath({
      rootDir,
      segments: [slug],
      escapeMessage: CAMPAIGN_PATH_ESCAPE_MESSAGE
    });
    const markdown = `# ${draft.title}\n\n${draft.synopsis}\n`;

    try {
      await fs.writeFile(file, markdown, {
        encoding: 'utf8',
        flag: 'wx'
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
        throw new Error(`Campaign draft already exists for slug: ${slug}`, { cause: error });
      }

      throw error;
    }

    let canonEntryId: string | undefined;

    try {
      canonEntryId =
        input.promoteToCampaignId === undefined
          ? undefined
          : this.canon.promote({
              campaignId: input.promoteToCampaignId,
              kind: 'campaign_draft',
              title: draft.title,
              body: markdown
            });
    } catch (error) {
      await fs.rm(file, { force: true });
      await fs.rmdir(dir).catch(() => undefined);
      throw error;
    }

    return {
      files: [file],
      slug,
      title: draft.title,
      canonEntryId,
      canonPromoted: canonEntryId !== undefined
    };
  }
}
