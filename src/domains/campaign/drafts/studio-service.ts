import fs from 'node:fs/promises';
import path from 'node:path';
import type { PlayMode } from '#shared/core-types.js';
import {
  isPathInside,
  PathEscapeError,
  resolveContainedRealPath
} from '#infra/filesystem/contained-path.js';

type Draft = {
  slug: string;
  title: string;
  synopsis: string;
};

const CAMPAIGN_PATH_ESCAPE_MESSAGE = 'Generated campaign path must stay under rootDir';

function assertValidSlug(slug: string): string {
  if (!/^[a-zA-Z0-9-]+$/.test(slug)) {
    throw new Error('Generated campaign slug must be a single safe path segment');
  }

  return slug;
}

export function createStudioService(deps: {
  generateDraft: (input: { theme: string; playMode: PlayMode }) => Promise<Draft>;
  promoteDraft?: (input: { draft: Draft; markdown: string }) => Promise<string> | string;
}) {
  return {
    async generateCampaign(input: { rootDir: string; theme: string; playMode: PlayMode }) {
      const draft = await deps.generateDraft(input);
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
        canonEntryId = deps.promoteDraft
          ? await deps.promoteDraft({
              draft,
              markdown
            })
          : undefined;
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
  };
}
