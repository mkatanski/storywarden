import { z } from 'zod';
import type { PlayMode } from '#domains/campaign/index.js';
import type { AgentRuntime } from '#infra/ai/runtime.js';

/** What the model returns for a campaign draft. */
export const campaignDraftSchema = z.object({
  title: z.string().min(1),
  synopsis: z.string().min(1)
});

type DraftRequest = { theme: string; playMode: PlayMode };

function slugifyTitle(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return slug || 'campaign-draft';
}

export function buildStudioPrompt(input: DraftRequest) {
  return `
You create concise tabletop campaign seeds for a local terminal RPG assistant.
Return a vivid title and a 1-2 sentence synopsis.
Match the requested play mode: ${input.playMode}. Solo can be intimate, kids should stay adventurous and age-appropriate, mixed should stay accessible.
Avoid copyrighted setting names unless the user provided them.
Theme: ${input.theme}
Respond with JSON matching the requested schema.
`.trim();
}

const NO_DRAFT = 'Campaign studio did not return a draft';

async function generateDraft(runtime: AgentRuntime, input: DraftRequest) {
  try {
    return await runtime.generate({ input: buildStudioPrompt(input), output: campaignDraftSchema });
  } catch (error) {
    // A reply that misses a field or has an empty one is no draft; other errors pass through.
    if (error instanceof z.ZodError) {
      throw new Error(NO_DRAFT, { cause: error });
    }

    throw error;
  }
}

/** The campaign draft agent: one structured generation per draft, slugged by its title. */
export function createDraftGenerator(runtime: AgentRuntime) {
  return async (input: DraftRequest) => {
    const draft = await generateDraft(runtime, input);

    if (!draft.title.trim() || !draft.synopsis.trim()) {
      throw new Error(NO_DRAFT);
    }

    return {
      slug: slugifyTitle(draft.title),
      title: draft.title,
      synopsis: draft.synopsis
    };
  };
}
