import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { SaveCheckpointCommand, SessionRepository } from '@storywarden/campaigns';
import { RulesRepository } from '@storywarden/rules';
import type { SessionHandle } from '../api/handles.types';
import type { CampaignDraftResult } from '../api/views.types';
import { toCampaignInfo } from '../campaign-info';
import { CharacterHandles } from '../characters/campaign-characters';
import type { LiveNarration } from './narration';
import { SessionAudits } from './session-audit';
import { createSessionPolicy } from './session-policy';
import type { LiveSessionSetup } from './session-setup';

/**
 * Builds the typed handle of each live session. A handle owns the session's one
 * `CampaignCharacters` instance, so a character draft started through any caller is the same
 * draft.
 */
@Injectable()
export class SessionHandles {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly eventLog: EventLogRepository,
    private readonly rules: RulesRepository,
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly audits: SessionAudits,
    private readonly characterHandles: CharacterHandles
  ) {}

  /** The handle of the live session `setup` describes, with its GM side. */
  create(setup: LiveSessionSetup, narration: LiveNarration): SessionHandle {
    const { activeCampaign, campaignId, sessionId, session } = setup;
    const { eventLog, rules } = this;
    const audit = this.audits.forSession(campaignId, sessionId);

    return {
      campaign: toCampaignInfo(activeCampaign),
      session: { id: sessionId, title: this.readSessionTitle(sessionId) },
      characters: this.characterHandles.forCampaign({
        campaign: setup.campaign,
        suggest: setup.generateCharacterSuggestion,
        session
      }),
      policy: createSessionPolicy(
        { commandBus: this.commandBus, queryBus: this.queryBus },
        session
      ),
      runGmTurn: narration.runGmTurn,
      searchRules(query) {
        const hit = rules.search(query, { packId: setup.rulesPackId }).at(0);
        eventLog.append(sessionId, 'rules_lookup', { query });

        return hit ? { title: hit.title } : null;
      },
      saveCheckpoint: async (label) => ({
        id: await this.commandBus.execute(new SaveCheckpointCommand(session, label)),
        label
      }),
      getAudit: audit.getAudit,
      explainTurn: audit.explainTurn,
      draftCampaign: (theme) => this.draftCampaign(setup, theme),
      end: narration.end
    };
  }

  /** The persisted title of the session, read once when the handle is built. */
  private readSessionTitle(sessionId: string) {
    const session = this.sessions.get(sessionId);

    if (!session) {
      throw new Error(`Missing session: ${sessionId}`);
    }

    return session.title;
  }

  /** Drafts a campaign seed into the campaign directory and records `campaign_drafted`. */
  private async draftCampaign(
    setup: LiveSessionSetup,
    theme: string
  ): Promise<CampaignDraftResult> {
    const { campaignId, sessionId, dataDir, playMode, studio } = setup;
    const result = await studio.generateCampaign({
      rootDir: path.join(dataDir, 'campaigns', campaignId),
      theme,
      playMode
    });

    this.eventLog.append(sessionId, 'campaign_drafted', {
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
}
