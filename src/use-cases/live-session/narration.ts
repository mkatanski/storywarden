import { createGmSession } from './gm/gm-session.js';
import { runGmTurn, type GmTurnDeps } from './gm-turn.js';
import {
  buildLifecycleContext,
  buildNarrationContext,
  type NarrationContextDeps
} from './narration-context.js';
import { loadCurrentCampaignRuntimeResources } from './runtime-resources.js';
import { endSession, runSessionOpening, type SessionLifecycleDeps } from './session-lifecycle.js';
import type { LiveSessionSetup } from './session-setup.js';
import type { OpeningKind } from './types.js';
import type { Narration, SessionEndResult } from '../api/views.js';

/** The GM side of a live session: the session opening, the end of the session, and a GM turn. */
export type LiveNarration = {
  runOpening: (openingKind: OpeningKind) => Promise<Narration>;
  end: () => Promise<SessionEndResult>;
  runGmTurn: (input: string) => Promise<Narration>;
};

/**
 * Wires the GM side of a live session: the GM session, the context builders, the session
 * opening, the end of the session (wrap-up and close), and the free-text GM turn.
 */
export function createLiveNarration(setup: LiveSessionSetup): LiveNarration {
  const { appScope, campaignScope, sessionScope } = setup;
  const { campaignId, dataDir, sessionId } = setup;
  const { eventLog, turns } = appScope.audit;
  const { campaigns, sessions } = appScope.campaign;
  const gm = createGmSession({
    runtime: setup.agentRuntime,
    toolAccess: setup.gmToolAccess,
    ...setup.gmPaths
  });
  const loadRuntimeResources = () =>
    loadCurrentCampaignRuntimeResources({
      campaigns,
      campaignId,
      dataDir,
      systemsRoot: setup.systemsRoot,
      advancementProviders: setup.advancementProviders
    });
  const contextDeps: NarrationContextDeps = {
    sessionId,
    playMode: setup.playMode,
    campaignDir: setup.campaignDir,
    rulesPackId: campaignScope.rulesPack.id,
    sessions,
    eventLog,
    rules: appScope.rules.rules,
    characterScope: campaignScope.actors.characterScope,
    narrativeContextService: campaignScope.narrative.narrativeContextService,
    cadenceService: sessionScope.cadence.cadenceService,
    loadRuntimeResources
  };
  const lifecycleDeps: SessionLifecycleDeps = {
    sessionId,
    sessions,
    eventLog,
    gm,
    buildLifecycleContext: (input) => buildLifecycleContext(contextDeps, input)
  };
  const gmTurnDeps: GmTurnDeps = {
    sessionId,
    sessions,
    turns,
    eventLog,
    narrativeInfluenceService: sessionScope.narrative.narrativeInfluenceService,
    state: setup.state,
    gm,
    loadRuntimeResources,
    buildNarrationContext: (input) => buildNarrationContext(contextDeps, input)
  };

  return {
    runOpening: (openingKind: OpeningKind) => runSessionOpening(lifecycleDeps, openingKind),
    end: () => endSession(lifecycleDeps),
    runGmTurn: (input: string) => runGmTurn(gmTurnDeps, input)
  };
}
