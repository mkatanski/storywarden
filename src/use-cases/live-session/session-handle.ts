import path from 'node:path';
import type { SessionHandle } from '../api/handles.js';
import type { CampaignDraftResult } from '../api/views.js';
import { createCampaignCharacters } from '../characters/campaign-characters.js';
import type { LiveNarration } from './narration.js';
import { createSessionAudit } from './session-audit.js';
import { createSessionPolicy } from './session-policy.js';
import type { LiveSessionSetup } from './session-setup.js';

/** The persisted title of the session, read once when the handle is built. */
function readSessionTitle(setup: LiveSessionSetup) {
  const session = setup.storage.repos.sessions.get(setup.sessionId);

  if (!session) {
    throw new Error(`Missing session: ${setup.sessionId}`);
  }

  return session.title;
}

/** Drafts a campaign seed into the campaign directory and records `campaign_drafted`. */
async function draftCampaign(setup: LiveSessionSetup, theme: string): Promise<CampaignDraftResult> {
  const { campaignId, sessionId, dataDir, playMode, studio } = setup;
  const result = await studio.generateCampaign({
    rootDir: path.join(dataDir, 'campaigns', campaignId),
    theme,
    playMode
  });

  setup.storage.eventLog.append(sessionId, 'campaign_drafted', {
    canonEntryId: result.canonEntryId,
    canonPromoted: result.canonPromoted,
    files: result.files,
    slug: result.slug,
    theme,
    title: result.title
  });

  return {
    title: result.title,
    slug: result.slug,
    files: result.files,
    canonPromoted: result.canonPromoted,
    canonEntryId: result.canonEntryId
  };
}

/**
 * The typed handle of one live session. It owns the session's one `CampaignCharacters` instance,
 * so a character draft started through any caller is the same draft.
 */
export function createSessionHandle(
  setup: LiveSessionSetup,
  narration: LiveNarration
): SessionHandle {
  const { storage, campaignRuntime, sessionRuntime, activeCampaign, campaignId, sessionId } = setup;
  const { eventLog, rules } = storage;
  const { campaigns, turns, explanations } = storage.repos;
  const audit = createSessionAudit({
    campaignId,
    sessionId,
    campaigns,
    turns,
    explanations,
    eventLog
  });

  return {
    campaign: {
      id: activeCampaign.id,
      name: activeCampaign.name,
      systemModuleId: activeCampaign.systemModuleId,
      systemModuleVersion: activeCampaign.systemModuleVersion,
      playMode: activeCampaign.playMode
    },
    session: { id: sessionId, title: readSessionTitle(setup) },
    characters: createCampaignCharacters({
      campaignId,
      transaction: storage.transaction,
      runtime: campaignRuntime,
      session: { sessionId, eventLog, toolContext: sessionRuntime.toolContext }
    }),
    policy: createSessionPolicy(setup.policyService),
    runGmTurn: narration.runGmTurn,
    searchRules(query) {
      const hit = rules.search(query, { packId: campaignRuntime.rulesPack.id }).at(0);
      eventLog.append(sessionId, 'rules_lookup', { query });

      return hit ? { title: hit.title } : null;
    },
    async saveCheckpoint(label) {
      return { id: await sessionRuntime.saveCheckpoint(label), label };
    },
    getAudit: audit.getAudit,
    explainTurn: audit.explainTurn,
    draftCampaign: (theme) => draftCampaign(setup, theme),
    end: narration.end
  };
}
