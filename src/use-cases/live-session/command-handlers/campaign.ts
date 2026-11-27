import type { SessionHandle } from '../../api/handles.js';
import type { LiveCommandHandler } from '../types.js';

/** Transitional `/campaign <theme>` adapter over `draftCampaign`. */
export function createCampaignCommandHandler(
  session: Pick<SessionHandle, 'draftCampaign'>
): LiveCommandHandler {
  return async (args) => {
    const theme = args.join(' ').trim();

    if (!theme) {
      return { output: 'Usage: /campaign <theme>' };
    }

    const result = await session.draftCampaign(theme);

    return {
      output: `Campaign drafted: ${result.title}`
    };
  };
}
