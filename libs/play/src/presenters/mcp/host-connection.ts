import type { CampaignRecord } from '@storywarden/campaigns';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignCharacters } from '../../application/api/handles.types';
import type { CharacterHandles } from '../../application/characters/campaign-characters';
import { campaignContextOf } from '../../application/play-contexts';
import type { ExternalGmToolRegistries } from '../../application/tool-server/external-gm-tool-registries';

/** The live session a connection opened, which the client's model drives as an external GM. */
export type HostSession = {
  /** The live session's value, which keys its turn in progress. */
  readonly session: SessionContext;
  readonly title: string;
  /** The session's tools, each call a turn change of the live session (`ExternalGmToolRegistries`). */
  readonly tools: SessionToolRegistry;
};

/** The live session to play, as `OpenExternalGmSessionCommand` opened it. */
export type OpenedHostSession = Pick<HostSession, 'session' | 'title'>;

/**
 * The campaign a connection plays: the one it created or chose, the handle of its characters,
 * which keeps the character draft in progress, and the session it opened, if any.
 */
export type HostCampaign = {
  readonly campaign: CampaignRecord;
  readonly characters: CampaignCharacters;
  readonly session: HostSession | undefined;
};

/**
 * What one client connection of the MCP server plays: at most one campaign, and at most one open
 * session of it. It is a value the connection's caller holds, never a provider, so one application
 * context can serve several connections. Its character handle records its events in the open
 * session, and in none before one is open, as the TUI's onboarding does.
 *
 * A session the connection leaves, by choosing another campaign or after the session ended, goes
 * with the live session's value, and its runtime with it; a turn it had in progress stays in
 * progress in the database until a later process opens the session again.
 */
export class HostConnection {
  private current: HostCampaign | undefined;

  constructor(
    private readonly characterHandles: CharacterHandles,
    private readonly externalGmTools: ExternalGmToolRegistries
  ) {}

  /** The campaign the connection plays, if it chose one. */
  get campaign(): HostCampaign | undefined {
    return this.current;
  }

  /**
   * Plays `campaign` from now on. Choosing the campaign it already plays keeps its open session and
   * its character draft; choosing another one leaves both behind.
   */
  choose(campaign: CampaignRecord): HostCampaign {
    if (this.current?.campaign.id !== campaign.id) {
      this.current = this.play(campaign, undefined);
    }

    return this.current;
  }

  /**
   * Plays the live session `opened` of `campaign`, which an external GM drives, from now on. Its
   * character handle records in the session, so a draft begun before it opened is left behind, as
   * when the TUI's onboarding starts the first session.
   */
  open(campaign: CampaignRecord, { session, title }: OpenedHostSession): HostCampaign {
    this.current = this.play(campaign, {
      session,
      title,
      tools: this.externalGmTools.forSession(session)
    });

    return this.current;
  }

  /** Stops playing the open session, after it ended; the campaign stays chosen. */
  dropSession(): void {
    if (this.current?.session) {
      this.current = this.play(this.current.campaign, undefined);
    }
  }

  /** The campaign the connection plays; without one, an error that names the tools to call first. */
  requireCampaign(): HostCampaign {
    if (!this.current) {
      throw new Error('No campaign is chosen: call create_campaign or choose_campaign first.');
    }

    return this.current;
  }

  /** The session the connection has open; without one, an error that names the tool to call first. */
  requireSession(): HostSession {
    const session = this.current?.session;

    if (!session) {
      throw new Error('No session is open: call open_session first.');
    }

    return session;
  }

  private play(campaign: CampaignRecord, session: HostSession | undefined): HostCampaign {
    return {
      campaign,
      characters: this.characterHandles.forCampaign({
        campaign: campaignContextOf(campaign),
        // No draft agent: the client's model talks the character through with the player itself.
        suggest: undefined,
        session: session?.session ?? null
      }),
      session
    };
  }
}
