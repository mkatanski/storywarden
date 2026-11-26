import path from 'node:path';
import type { PlayMode } from '../../../core/types.js';
import type { Storage } from '../../../runtime/index.js';
import type { createLocalStudio } from '../../studio.js';
import type { LiveCommandHandler } from '../types.js';

export type CampaignCommandDeps = {
  campaignId: string;
  sessionId: string;
  dataDir: string;
  playMode: PlayMode;
  studio: ReturnType<typeof createLocalStudio>;
  eventLog: Storage['eventLog'];
};

/** `/campaign <theme>`: drafts a campaign seed into the campaign directory. */
export function createCampaignCommandHandler(deps: CampaignCommandDeps): LiveCommandHandler {
  const { campaignId, sessionId, dataDir, playMode, studio, eventLog } = deps;

  return async (args) => {
    const theme = args.join(' ').trim();

    if (!theme) {
      return { output: 'Usage: /campaign <theme>' };
    }

    const result = await studio.generateCampaign({
      rootDir: path.join(dataDir, 'campaigns', campaignId),
      theme,
      playMode
    });

    eventLog.append(sessionId, 'campaign_drafted', {
      canonEntryId: result.canonEntryId,
      canonPromoted: result.canonPromoted,
      files: result.files,
      slug: result.slug,
      theme,
      title: result.title
    });

    return {
      output: `Campaign drafted: ${result.title}`
    };
  };
}
