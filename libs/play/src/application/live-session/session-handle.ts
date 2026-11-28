import path from 'node:path';
import { promiseTry } from '@storywarden/shared/util';
import type { SessionHandle } from '../api/handles.types';
import type { CampaignDraftResult } from '../api/views.types';
import { toCampaignInfo } from '../campaign-info';
import { createCampaignCharacters } from '../characters/campaign-characters';
import type { LiveNarration } from './narration';
import { createSessionAudit } from './session-audit';
import { createSessionPolicy } from './session-policy';
import type { LiveSessionSetup } from './session-setup';

/** The persisted title of the session, read once when the handle is built. */
function readSessionTitle(setup: LiveSessionSetup) {
  const session = setup.appScope.campaign.sessions.get(setup.sessionId);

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

  setup.appScope.eventLog.append(sessionId, 'campaign_drafted', {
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
  const { appScope, campaignScope, sessionScope, activeCampaign, campaignId, sessionId } = setup;
  const { eventLog, turns, explanations, rules } = appScope;
  const { campaigns } = appScope.campaign;
  const audit = createSessionAudit({
    campaignId,
    sessionId,
    campaigns,
    turns,
    explanations,
    eventLog
  });

  return {
    campaign: toCampaignInfo(activeCampaign),
    session: { id: sessionId, title: readSessionTitle(setup) },
    characters: createCampaignCharacters({
      campaign: campaignScope.campaignContext,
      transaction: appScope.transaction,
      characters: appScope.characters,
      suggest: campaignScope.generateCharacterSuggestion,
      session: { context: () => sessionScope.sessionContext(), eventLog }
    }),
    policy: createSessionPolicy(appScope.campaign.policyService, () =>
      sessionScope.sessionContext()
    ),
    runGmTurn: narration.runGmTurn,
    searchRules(query) {
      const hit = rules.search(query, { packId: campaignScope.rulesPack.id }).at(0);
      eventLog.append(sessionId, 'rules_lookup', { query });

      return hit ? { title: hit.title } : null;
    },
    saveCheckpoint(label) {
      return promiseTry(() => ({ id: setup.saveCheckpoint(label), label }));
    },
    getAudit: audit.getAudit,
    explainTurn: audit.explainTurn,
    draftCampaign: (theme) => draftCampaign(setup, theme),
    end: narration.end
  };
}
