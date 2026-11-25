import path from 'node:path';
import { loadConfig } from '../config/env.js';
import type { PlayMode } from '../core/types.js';
import { createStudioService } from '../content/studio-service.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCanonRepository } from '../db/repositories/canon-repository.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCodexClient } from '../providers/codex-sdk.js';
import { promiseTry } from '../core/promise-try.js';

type EnvInput = Record<string, string | undefined>;

type Draft = {
  slug: string;
  title: string;
  synopsis: string;
};

type LocalStudioOptions = {
  autoPromote?: boolean;
  campaignId?: string;
  campaignName?: string;
  dataDir?: string;
  generateDraft?: (input: { theme: string; playMode: PlayMode }) => Promise<Draft>;
  playMode?: PlayMode;
};

const DEFAULT_CAMPAIGN_ID = 'default-campaign';
const DEFAULT_CAMPAIGN_NAME = 'Local Campaign';
const studioDraftSchema = {
  type: 'object',
  properties: {
    synopsis: { type: 'string', minLength: 1 },
    title: { type: 'string', minLength: 1 }
  },
  required: ['title', 'synopsis'],
  additionalProperties: false
} as const;

function slugifyTitle(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return slug || 'campaign-draft';
}

function buildStudioPrompt(input: { theme: string; playMode: PlayMode }) {
  return `
You create concise tabletop campaign seeds for a local terminal RPG assistant.
Return a vivid title and a 1-2 sentence synopsis.
Match the requested play mode: ${input.playMode}. Solo can be intimate, kids should stay adventurous and age-appropriate, mixed should stay accessible.
Avoid copyrighted setting names unless the user provided them.
Theme: ${input.theme}
Respond with JSON matching the requested schema.
`.trim();
}

function createCodexDraftGenerator(env: EnvInput) {
  const config = loadConfig(env);
  const codex = createCodexClient(config);

  return async (input: { theme: string; playMode: PlayMode }) => {
    const thread = codex.startThread({
      networkAccessEnabled: false,
      sandboxMode: 'read-only',
      skipGitRepoCheck: true,
      workingDirectory: process.cwd()
    });
    const result = await thread.run(buildStudioPrompt(input), {
      outputSchema: studioDraftSchema
    });

    const finalOutput = JSON.parse(result.finalResponse) as {
      synopsis: string;
      title: string;
    };

    if (!finalOutput.title.trim() || !finalOutput.synopsis.trim()) {
      throw new Error('Campaign studio did not return a draft');
    }

    return {
      slug: slugifyTitle(finalOutput.title),
      title: finalOutput.title,
      synopsis: finalOutput.synopsis
    };
  };
}

export function createLocalStudio(env: EnvInput, options: LocalStudioOptions) {
  const config = loadConfig(env);
  const dataDir = path.resolve(options.dataDir ?? config.dataDir);
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const canon = createCanonRepository(db);
  const campaignId = options.campaignId ?? DEFAULT_CAMPAIGN_ID;

  campaigns.ensure({
    id: campaignId,
    name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode: options.playMode ?? 'solo'
  });

  return createStudioService({
    generateDraft: options.generateDraft ?? createCodexDraftGenerator(env),
    promoteDraft:
      options.autoPromote === false
        ? undefined
        : ({ draft, markdown }) =>
            promiseTry(() =>
              canon.promote({
                campaignId,
                kind: 'campaign_draft',
                title: draft.title,
                body: markdown
              })
            )
  });
}
