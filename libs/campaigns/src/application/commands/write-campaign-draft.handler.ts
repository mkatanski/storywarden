import fs from 'node:fs/promises';
import path from 'node:path';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';
import {
  isPathInside,
  PathEscapeError,
  resolveContainedRealPath
} from '@storywarden/core/filesystem';
import { CampaignDraftWrittenEvent } from '../../domain/events/campaign-draft-written.event';
import { InvalidCampaignDraftError } from '../../domain/invalid-campaign-draft.error';
import { CanonRepository } from '../ports/canon.repository';
import {
  WriteCampaignDraftCommand,
  type WrittenCampaignDraft
} from './write-campaign-draft.command';

const CAMPAIGN_PATH_ESCAPE_MESSAGE = 'Generated campaign path must stay under rootDir';

function assertValidSlug(slug: string): string {
  if (!/^[a-zA-Z0-9-]+$/.test(slug)) {
    throw InvalidCampaignDraftError.unsafeSlug();
  }

  return slug;
}

/**
 * Writes the draft's file, never over another draft's, then promotes it to the canon of the
 * campaign the command names, if it names one, and publishes `CampaignDraftWrittenEvent`. A failed
 * promotion removes the written draft again. A canon entry is written once and never changes, so
 * it is a record, not an aggregate. The file writes are awaited before the canon insert, which
 * depends on nothing they read.
 */
@CommandHandler(WriteCampaignDraftCommand)
export class WriteCampaignDraftHandler implements ICommandHandler<WriteCampaignDraftCommand> {
  constructor(
    private readonly canon: CanonRepository,
    private readonly eventBus: EventBus
  ) {}

  async execute({ input }: WriteCampaignDraftCommand): Promise<WrittenCampaignDraft> {
    const { draft } = input;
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
        throw InvalidCampaignDraftError.slugTaken(slug, error);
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

    this.eventBus.publish(
      new CampaignDraftWrittenEvent(
        slug,
        file,
        input.promoteToCampaignId === undefined || canonEntryId === undefined
          ? null
          : { campaignId: input.promoteToCampaignId, canonEntryId }
      )
    );

    return {
      files: [file],
      slug,
      title: draft.title,
      canonEntryId,
      canonPromoted: canonEntryId !== undefined
    };
  }
}
