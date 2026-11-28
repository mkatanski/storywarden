import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { CampaignRepository, EndSessionCommand, SessionRepository } from '@storywarden/campaigns';
import { CharacterScope } from '@storywarden/characters';
import { CombatService } from '@storywarden/combat';
import { GameSystemRegistry } from '@storywarden/game-systems';
import { NarrativeContextService, NarrativeInfluenceService } from '@storywarden/narrative';
import { RulesRepository } from '@storywarden/rules';
import { PromptBundles } from '../ports/prompt-bundles.port';
import { TurnContextFiles } from '../ports/turn-context-files.port';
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

/**
 * The GM side of a live session: the session opening, the end of the session, and a GM turn. A
 * session ends once: a second `end()` narrates and writes nothing, and resolves with the first
 * one's result; the first `end()` of a session another handle ended resolves with
 * `already_ended`.
 */
export type LiveNarration = {
  runOpening: (openingKind: OpeningKind) => Promise<Narration>;
  end: () => Promise<SessionEndResult>;
  runGmTurn: (input: string) => Promise<Narration>;
};

/**
 * Wires the GM side of each live session: the GM session, the context builders, the session
 * opening, the end of the session (wrap-up and close), and the free-text GM turn.
 */
@Injectable()
export class LiveNarrations {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly sessions: SessionRepository,
    private readonly turns: TurnRepository,
    private readonly eventLog: EventLogRepository,
    private readonly rules: RulesRepository,
    private readonly characterScope: CharacterScope,
    private readonly narrativeContextService: NarrativeContextService,
    private readonly narrativeInfluenceService: NarrativeInfluenceService,
    private readonly combatService: CombatService,
    private readonly systems: GameSystemRegistry,
    private readonly promptBundles: PromptBundles,
    private readonly turnContextFiles: TurnContextFiles,
    private readonly commandBus: CommandBus
  ) {}

  /** The GM side of the live session `setup` describes. */
  create(setup: LiveSessionSetup): LiveNarration {
    const { campaignId, dataDir, sessionId } = setup;
    const { campaigns, sessions, turns, eventLog, systems, promptBundles } = this;
    const gm = createGmSession({
      runtime: setup.agentRuntime,
      toolAccess: setup.gmToolAccess,
      turnContextFiles: this.turnContextFiles,
      ...setup.gmPaths
    });
    const loadRuntimeResources = () =>
      loadCurrentCampaignRuntimeResources({
        campaigns,
        campaignId,
        dataDir,
        systems,
        promptBundles
      });
    const contextDeps: NarrationContextDeps = {
      sessionId,
      playMode: setup.playMode,
      campaignDir: setup.campaignDir,
      rulesPackId: setup.rulesPackId,
      sessions,
      eventLog,
      rules: this.rules,
      campaign: setup.campaign,
      characterScope: this.characterScope,
      narrativeContextService: this.narrativeContextService,
      combatService: this.combatService,
      promptBundles,
      loadRuntimeResources
    };
    const lifecycleDeps: SessionLifecycleDeps = {
      sessionId,
      sessions,
      eventLog,
      gm,
      buildLifecycleContext: (input) => buildLifecycleContext(contextDeps, input),
      closeSession: () => this.commandBus.execute(new EndSessionCommand(setup.session))
    };
    const gmTurnDeps: GmTurnDeps = {
      sessionId,
      sessions,
      turns,
      eventLog,
      narrativeInfluenceService: this.narrativeInfluenceService,
      session: setup.session,
      state: setup.state,
      gm,
      loadRuntimeResources,
      buildNarrationContext: (input) => buildNarrationContext(contextDeps, input)
    };

    // The first `end()` ends the session; every later call shares its ending.
    let ending: Promise<SessionEndResult> | undefined;

    return {
      runOpening: (openingKind: OpeningKind) => runSessionOpening(lifecycleDeps, openingKind),
      end: () => (ending ??= endSession(lifecycleDeps)),
      runGmTurn: (input: string) => runGmTurn(gmTurnDeps, input)
    };
  }
}
