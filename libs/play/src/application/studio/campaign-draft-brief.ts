import { z } from 'zod';
import type { PlayMode } from '@storywarden/campaigns';
import { campaignDraftSchema } from './campaign-draft';

/** What a campaign draft is asked for with. */
export type CampaignDraftRequest = { theme: string; playMode: PlayMode };

/**
 * What any model needs to write a campaign draft: what to write, and the JSON Schema the draft
 * must match. The studio's own agent and an external model get the same brief.
 */
export type CampaignDraftBrief = {
  instructions: string;
  draftSchema: Record<string, unknown>;
};

function buildInstructions(request: CampaignDraftRequest) {
  return `
You create concise tabletop campaign seeds for a local terminal RPG assistant.
Return a vivid title and a 1-2 sentence synopsis.
Match the requested play mode: ${request.playMode}. Solo can be intimate, kids should stay adventurous and age-appropriate, mixed should stay accessible.
Avoid copyrighted setting names unless the user provided them.
Theme: ${request.theme}
Respond with JSON matching the requested schema.
`.trim();
}

/**
 * The brief of a campaign draft. The schema is draft-07, the dialect the MCP server lists its tool
 * schemas in.
 */
export function buildCampaignDraftBrief(request: CampaignDraftRequest): CampaignDraftBrief {
  return {
    instructions: buildInstructions(request),
    draftSchema: { ...z.toJSONSchema(campaignDraftSchema, { target: 'draft-07' }) }
  };
}
