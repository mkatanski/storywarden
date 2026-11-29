import type * as z from 'zod';
import { StructuredOutputError, type AgentRuntime } from '@storywarden/core/ai';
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
    // The model replied, but not with a usable draft: no draft, as a bad submission would be. Any
    // other error is the runtime's own failure and passes through.
    if (error instanceof StructuredOutputError) {
      throw new NoCampaignDraftError({ cause: error });
    }

    throw error;
  }
}
