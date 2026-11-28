import { createGmSession } from './gm/gm-session';
import { runGmTurn, type GmTurnDeps } from './gm-turn';
import {
  buildLifecycleContext,
  buildNarrationContext,
  type NarrationContextDeps
} from './narration-context';
import { loadCurrentCampaignRuntimeResources } from './runtime-resources';
import { endSession, runSessionOpening, type SessionLifecycleDeps } from './session-lifecycle';
import type { LiveSessionSetup } from './session-setup';
import type { OpeningKind } from './live-session.types';
import type { Narration, SessionEndResult } from '../api/views.types';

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
  const { eventLog, turns, rules } = appScope;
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
      systems: appScope.systems
    });
  const contextDeps: NarrationContextDeps = {
    sessionId,
    playMode: setup.playMode,
    campaignDir: setup.campaignDir,
    rulesPackId: campaignScope.rulesPack.id,
    sessions,
    eventLog,
    rules,
    campaign: campaignScope.campaignContext,
    characterScope: appScope.characters.characterScope,
    narrativeContextService: appScope.narrative.narrativeContextService,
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
    narrativeInfluenceService: appScope.narrative.narrativeInfluenceService,
    session: () => sessionScope.sessionContext(),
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
