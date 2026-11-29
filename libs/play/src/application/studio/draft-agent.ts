import { z } from 'zod';
import type { AgentRuntime } from '@storywarden/core/ai';
import { campaignDraftSchema } from './campaign-draft';
import type { CampaignDraftBrief } from './campaign-draft-brief';
import { NoCampaignDraftError } from './no-campaign-draft.error';

/**
 * The campaign draft agent: one structured generation on the configured runtime, from the same
 * brief an external model gets. A one-shot generation has no standing instructions, so the brief's
 * instructions are its whole input.
 */
export async function generateCampaignDraft(
  runtime: AgentRuntime,
  brief: CampaignDraftBrief
): Promise<z.output<typeof campaignDraftSchema>> {
  try {
    return await runtime.generate({ input: brief.instructions, output: campaignDraftSchema });
  } catch (error) {
    // The runtime reads the reply with `JSON.parse`, then with the schema. A reply that is not
    // JSON, or not a draft, is no draft, as a submission would be; any other error is the
    // runtime's own failure and passes through.
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      throw new NoCampaignDraftError({ cause: error });
    }

    throw error;
  }
}
