import type { QueryBus } from '@nestjs/cqrs';
import { GetSessionQuery, type CampaignRecord } from '@storywarden/campaigns';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignCharacters } from '../../application/api/handles.types';
import type { CharacterHandles } from '../../application/characters/campaign-characters';
import type { TurnChanges } from '../../application/live-session/turn-changes';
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
 * A campaign a connection plays: the one it created or chose, the handle of its characters, which
 * keeps the character draft in progress, and the session it opened, if any.
 */
export type HostCampaign = {
  readonly campaign: CampaignRecord;
  readonly characters: CampaignCharacters;
  readonly session: HostSession | undefined;
};

/** What the providers of the application context give every connection to work with. */
export type HostConnectionServices = {
  readonly characterHandles: CharacterHandles;
  readonly externalGmTools: ExternalGmToolRegistries;
  readonly turnChanges: TurnChanges;
  /** Reads a session's row, to tell whether a session that refused a call has ended. */
  readonly queryBus: QueryBus;
};

/**
 * What one client connection of the MCP server plays: one campaign at a time, with at most one open
 * session of it. It is a value the connection's caller holds, never a provider.
 *
 * The connection keeps every campaign it played, with its live session and character draft, so
 * choosing a campaign again resumes them: a live session stays one live session, with its turn in
 * progress, for as long as the connection lasts, and a turn left in progress when the process ends
 * is closed by the next process that opens the session. One application context may serve several
 * connections, but not two that play the same session at once: each would open a live session of
 * its own, with a turn of its own, and their turn changes would not wait for each other. Stdio
 * carries one connection per process.
 */
export class HostConnection {
  private current: HostCampaign | undefined;
  private readonly played = new Map<string, HostCampaign>();

  constructor(private readonly services: HostConnectionServices) {}

  /** The campaign the connection plays, if it chose one. */
  get campaign(): HostCampaign | undefined {
    return this.current;
  }

  /**
   * Plays `campaign` from now on, with its open session and character draft if the connection
   * played it before. The campaign it played until now keeps both, for when it is chosen again.
   */
  choose(campaign: CampaignRecord): HostCampaign {
    return this.play(this.played.get(campaign.id) ?? this.campaignOf(campaign, undefined));
  }

  /**
   * Plays the live session `opened` of `campaign`, which an external GM drives, from now on. Its
   * character handle records in the session, so a draft begun before it opened is left behind, as
   * when the TUI's onboarding starts the first session.
   */
  open(campaign: CampaignRecord, { session, title }: OpenedHostSession): HostCampaign {
    const tools = this.services.externalGmTools.forSession(session);

    return this.play(this.campaignOf(campaign, { session, title, tools }));
  }

  /** Stops playing the open session, after it ended; the campaign stays chosen. */
  dropSession(): void {
    if (this.current?.session) {
      this.play(this.campaignOf(this.current.campaign, undefined));
    }
  }

  /** The campaign the connection plays; without one, an error that names the tools to call first. */
  requireCampaign(): HostCampaign {
    if (!this.current) {
      throw new Error(
        'No campaign is chosen: call create_campaign or choose_campaign first (see list_campaigns).'
      );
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

  /**
   * Runs `call` on the session the connection has open. A call the session refuses because it ended
   * elsewhere (the TUI, or another connection, ended it) drops the session from the connection and
   * fails with an error that tells the model to open the campaign's next one; any other failure
   * passes through. Every host tool that works on the open session runs through it, as every
   * session tool does, so none keeps playing a session that ended.
   */
  async runInSession<T>(call: (session: HostSession) => Promise<T>): Promise<T> {
    const session = this.requireSession();

    try {
      return await call(session);
    } catch (error) {
      const { sessionId } = session.session;

      if (await this.hasEnded(sessionId)) {
        if (this.current?.session === session) {
          this.dropSession();
        }

        throw new Error(
          `Session ${sessionId} has ended: call open_session to open the campaign's next session.`,
          { cause: error }
        );
      }

      throw error;
    }
  }

  /**
   * Runs `write`, a character write of `tool`, on the campaign the connection plays. In an open
   * session it runs as an external GM's call of a tool that writes (`runInSession`): one turn change
   * of the session, in the turn in progress or an implicit turn opened for it, so its events carry a
   * turn whatever the model called before. Before the campaign's first session it logs nothing, and
   * runs at once.
   */
  writeCharacters<T>(
    tool: string,
    write: (characters: CampaignCharacters) => Promise<T>
  ): Promise<T> {
    const { characters, session } = this.requireCampaign();

    return session
      ? this.runInSession(({ session: value }) =>
          this.services.turnChanges.runToolCall(value, { name: tool, readOnly: false }, () =>
            write(characters)
          )
        )
      : write(characters);
  }

  /**
   * Runs `call`, an owner's read or policy change, on the open session's value as one turn change
   * that opens no implicit turn (`TurnChanges.runWithoutImplicitTurn`): after the calls queued
   * before it, in the turn in progress if there is one, outside a turn in none, and refused once the
   * session ended. The owner's reads hold nothing a turn holds, and neither does a policy change:
   * campaigns logs it in no turn, because the owner changes the policy between turns, so an implicit
   * turn opened for it would hold nothing but its own entry.
   */
  runOwnerCall<T>(call: (session: SessionContext) => Promise<T>): Promise<T> {
    return this.runInSession(({ session }) =>
      this.services.turnChanges.runWithoutImplicitTurn(session, () => call(session))
    );
  }

  /** Whether the session's row says it ended; a lookup that fails says nothing, so it is false. */
  private async hasEnded(sessionId: string): Promise<boolean> {
    try {
      const { status } = await this.services.queryBus.execute(new GetSessionQuery(sessionId));

      return status === 'closed';
    } catch {
      return false;
    }
  }

  private play(played: HostCampaign): HostCampaign {
    this.played.set(played.campaign.id, played);
    this.current = played;

    return played;
  }

  private campaignOf(campaign: CampaignRecord, session: HostSession | undefined): HostCampaign {
    return {
      campaign,
      characters: this.services.characterHandles.forCampaign({
        campaign: campaignContextOf(campaign),
        // No draft agent: the client's model talks the character through with the player itself.
        suggest: undefined,
        session: session?.session ?? null
      }),
      session
    };
  }
}
