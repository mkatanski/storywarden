import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository, GetOwnerAuditQuery } from '@storywarden/audit';
import { SaveCheckpointCommand } from '@storywarden/campaigns';
import type { SuggestCharacterCreation } from '@storywarden/characters';
import { AgentRuntime } from '@storywarden/core/ai';
import { DatabaseOptions } from '@storywarden/core/database';
import { LookUpRulesCommand } from '@storywarden/rules';
import type { SessionEndResult } from '../api/views.types';
import { toCampaignInfo } from '../campaign-info';
import { CharacterHandles } from '../characters/campaign-characters';
import { DraftCampaignCommand } from '../commands/draft-campaign.command';
import { NarrateOpeningCommand } from '../commands/narrate-opening.command';
import type { OpenedLiveSession } from '../commands/open-live-session.command';
import { PlayTurnCommand } from '../commands/play-turn.command';
import { WrapUpSessionCommand } from '../commands/wrap-up-session.command';
import { campaignContextOf } from '../play-contexts';
import { ExplainTurnQuery } from '../queries/explain-turn.query';
import { createSessionPolicy } from './session-policy';
import type { LiveSession } from './live-session.types';

/**
 * Builds the typed handle of each live session, whose operations dispatch the commands and queries
 * of play and the other contexts with the session the live session was opened with. A handle owns
 * the session's one `CampaignCharacters` instance, so a character draft started through any caller
 * is the same draft. A session ends once: a handle's second `end()` narrates and writes nothing,
 * and resolves with the first one's result.
 */
@Injectable()
export class SessionHandles {
  constructor(
    private readonly database: DatabaseOptions,
    private readonly agentRuntime: AgentRuntime,
    private readonly eventLog: EventLogRepository,
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly characterHandles: CharacterHandles
  ) {}

  /**
   * The handle of the live session `opened` describes; `suggest` asks for a new character draft's
   * opening.
   */
  create(opened: OpenedLiveSession, suggest: SuggestCharacterCreation | undefined): LiveSession {
    const { campaign, session } = opened;
    const { commandBus, queryBus, eventLog } = this;
    // The first `end()` ends the session; every later call shares its ending.
    let ending: Promise<SessionEndResult> | undefined;

    return {
      campaign: toCampaignInfo(campaign),
      session: { id: session.sessionId, title: opened.title },
      characters: this.characterHandles.forCampaign({
        campaign: campaignContextOf(campaign),
        suggest,
        session
      }),
      // The TUI's `/policy`: the owner's own terminal, with full control of the policy.
      policy: createSessionPolicy({ commandBus, queryBus }, session, 'none'),
      runGmTurn: (text) => commandBus.execute(new PlayTurnCommand(session, text)),
      searchRules: async (query) => {
        const hit = (await commandBus.execute(new LookUpRulesCommand(session, query))).at(0);

        return hit ? { title: hit.title } : null;
      },
      saveCheckpoint: async (label) => ({
        id: await commandBus.execute(new SaveCheckpointCommand(session, label)),
        label
      }),
      getAudit: () => queryBus.execute(new GetOwnerAuditQuery(session)),
      explainTurn: (selector) => queryBus.execute(new ExplainTurnQuery(session, selector)),
      draftCampaign: (theme) => commandBus.execute(new DraftCampaignCommand(session, theme)),
      end: () => (ending ??= commandBus.execute(new WrapUpSessionCommand(session))),
      dataFile: this.database.file,
      model: this.agentRuntime.description.model,
      runOpening: (openingKind) =>
        commandBus.execute(new NarrateOpeningCommand(session, openingKind)),
      listEvents(limit = 50) {
        return eventLog.listRecent(session.sessionId, limit).reverse();
      }
    };
  }
}
