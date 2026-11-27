import { createNarrationRunners, type NarrationOptions } from './gm-runtime.js';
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

/**
 * Wires the GM side of a live session: the narration runners, the context builders, the session
 * opening, the end of the session (wrap-up and close), and the free-text GM turn.
 */
export function createLiveNarration(setup: LiveSessionSetup, options: NarrationOptions) {
  const { storage, campaignRuntime, sessionRuntime, registry } = setup;
  const { campaignId, dataDir, sessionId } = setup;
  const { eventLog } = storage;
  const { campaigns, sessions, turns } = storage.repos;
  const { runNarration, runLifecycleNarration } = createNarrationRunners(
    {
      agentRuntime: setup.agentRuntime,
      gmToolAccess: setup.gmToolAccess,
      gmPaths: setup.gmPaths,
      campaignId,
      campaigns
    },
    options
  );
  const loadRuntimeResources = () =>
    loadCurrentCampaignRuntimeResources({ campaigns, campaignId, dataDir });
  const contextDeps: NarrationContextDeps = {
    sessionId,
    playMode: setup.playMode,
    campaignDir: setup.campaignDir,
    rulesPackId: campaignRuntime.rulesPack.id,
    sessions,
    eventLog,
    rules: storage.rules,
    characterScope: campaignRuntime.characterScope,
    narrativeContextService: campaignRuntime.narrativeContextService,
    cadenceService: sessionRuntime.cadenceService,
    loadRuntimeResources
  };
  const lifecycleDeps: SessionLifecycleDeps = {
    sessionId,
    sessions,
    eventLog,
    registry,
    runLifecycleNarration,
    buildLifecycleContext: (input) => buildLifecycleContext(contextDeps, input)
  };
  const gmTurnDeps: GmTurnDeps = {
    sessionId,
    sessions,
    turns,
    eventLog,
    toolContext: sessionRuntime.toolContext,
    registry,
    state: setup.state,
    runNarration,
    loadRuntimeResources,
    buildNarrationContext: (input) => buildNarrationContext(contextDeps, input)
  };

  return {
    runOpening: (openingKind: OpeningKind) => runSessionOpening(lifecycleDeps, openingKind),
    end: () => endSession(lifecycleDeps),
    runGmTurn: (input: string) => runGmTurn(gmTurnDeps, input)
  };
}

export type LiveNarration = ReturnType<typeof createLiveNarration>;
