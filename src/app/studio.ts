import path from 'node:path';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import type { PlayMode } from '#domains/campaign/types.js';
import { createStudioService } from '#domains/campaign/drafts/studio-service.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { createCanonRepository } from '#domains/campaign/canon-repository.js';
import { createCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { createCodexClient } from '#gm/adapters/codex/codex-sdk.js';
import { promiseTry } from '#shared/promise-try.js';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
} from './live-session/defaults.js';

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

  // An existing campaign keeps its pinned module; a new one gets the live session's default.
  campaigns.ensure({
    id: campaignId,
    name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode: options.playMode ?? 'solo',
    systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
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
