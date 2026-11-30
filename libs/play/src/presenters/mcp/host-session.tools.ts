import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { GetSessionQuery, type CampaignRecord } from '@storywarden/campaigns';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { toCampaignInfo } from '../../application/campaign-info';
import { EndSessionWithoutWrapUpCommand } from '../../application/commands/end-session-without-wrap-up.command';
import { OpenExternalGmSessionCommand } from '../../application/commands/open-external-gm-session.command';
import { GetGmSessionBriefQuery } from '../../application/queries/get-gm-session-brief.query';
import { campaignInfoSchema, characterDraftSchema, sessionInfoSchema } from './dto/host.dto';
import { GM_PROTOCOL } from './gm-protocol';
import type { HostConnection, HostSession } from './host-connection';
import { HostTool } from './host-tool.decorator';
import { toSessionInfo } from './host-views';

const openSessionInput = z.object({});

const openSessionOutput = z.object({
  campaign: campaignInfoSchema,
  session: sessionInfoSchema.extend({
    /** False for a session started now, true for the open session picked up. */
    resumed: z.boolean()
  }),
  /** How to drive the session, and the standing instructions every turn is narrated under. */
  gm: z.object({
    protocol: z.string().min(1),
    instructions: z.string().min(1),
    locale: z.string().nullable()
  }),
  /** Where the story stands, from the stored turns: Storywarden keeps no chat history. */
  story: z.object({
    recap: z.string(),
    recentDialogue: z.array(z.string())
  })
});

/** The session a connection plays once `open_session` opened or picked it up. */
type OpenedSession = { campaign: CampaignRecord; session: HostSession; resumed: boolean };

const getPlayStatusInput = z.object({});

const getPlayStatusOutput = z.object({
  campaign: campaignInfoSchema.nullable(),
  session: sessionInfoSchema.nullable(),
  characterDraft: characterDraftSchema.nullable()
});

const endSessionWithoutWrapUpInput = z.object({});

const endSessionWithoutWrapUpOutput = z.object({
  status: z.literal('ended'),
  /** The session that ended. */
  session: sessionInfoSchema
});

/**
 * The host tools for the session the connection plays: open it, show what the connection plays, and
 * end the campaign's open session without a wrap-up when it keeps failing to open.
 *
 * Opening runs the session's startup and binds every session tool to it; the client's model then
 * drives it as an external GM, so a session tool that writes, called outside a turn, runs in an
 * implicit turn. Opening, or picking the open session up again, hands the model what it takes the
 * session up with (`GetGmSessionBriefQuery`) and the protocol, once: the client keeps the chat, so
 * the briefs of its turns carry only the session's state.
 *
 * Ending a session without a wrap-up (play's `EndSessionWithoutWrapUpCommand`) is for a session the
 * connection could not open. One the connection plays is refused: its live session may hold a turn
 * or a step in progress, and the wrap-up tools end it, whether or not the wrap-up succeeds.
 */
@Injectable()
export class HostSessionTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @HostTool({
    name: 'open_session',
    description:
      "Open the chosen campaign's session, its open one or its next one, and take it up as its " +
      'GM: returns the protocol to drive it by, the GM instructions and the story so far. The ' +
      'campaign needs a playable character. Every other session tool needs an open session.',
    input: openSessionInput,
    output: openSessionOutput
  })
  async openSession(
    _input: z.output<typeof openSessionInput>,
    connection: HostConnection
  ): Promise<z.output<typeof openSessionOutput>> {
    const { campaign, session, resumed } = await this.openedSession(connection);
    const brief = await this.queryBus.execute(new GetGmSessionBriefQuery(session.session));

    return {
      campaign: toCampaignInfo(campaign),
      session: { id: session.session.sessionId, title: session.title, resumed },
      gm: { protocol: GM_PROTOCOL, instructions: brief.instructions, locale: brief.locale ?? null },
      story: { recap: brief.recap, recentDialogue: [...brief.recentDialogue] }
    };
  }

  @HostTool({
    name: 'get_play_status',
    description:
      'Show what this connection plays: the chosen campaign, its open session and the character ' +
      'draft in progress, each null when there is none. A session open here may come from an ' +
      'earlier chat: call open_session to take it up with your GM instructions.',
    input: getPlayStatusInput,
    output: getPlayStatusOutput,
    readOnly: true
  })
  getPlayStatus(
    _input: z.output<typeof getPlayStatusInput>,
    connection: HostConnection
  ): Promise<z.output<typeof getPlayStatusOutput>> {
    return promiseTry(() => {
      const played = connection.campaign;

      return {
        campaign: played ? toCampaignInfo(played.campaign) : null,
        session: toSessionInfo(played?.session),
        characterDraft: played?.characters.activeDraft() ?? null
      };
    });
  }

  @HostTool({
    name: 'end_session_without_wrap_up',
    description:
      "End the chosen campaign's open session now, with no wrap-up, when open_session keeps " +
      'failing to open it and the player agrees; the audit records it, and open_session then ' +
      "opens the campaign's next session. A session open here ends with begin_session_wrap_up " +
      'instead.',
    input: endSessionWithoutWrapUpInput,
    output: endSessionWithoutWrapUpOutput,
    destructive: true
  })
  async endSessionWithoutWrapUp(
    _input: z.output<typeof endSessionWithoutWrapUpInput>,
    connection: HostConnection
  ): Promise<z.output<typeof endSessionWithoutWrapUpOutput>> {
    const { campaign } = connection.requireCampaign();
    const live = await this.stillOpenSession(connection);

    if (live) {
      throw new Error(
        `Session ${live.session.sessionId} is open here: end it with begin_session_wrap_up, ` +
          'which ends it whether or not the wrap-up succeeds.'
      );
    }

    const ended = await this.commandBus.execute(new EndSessionWithoutWrapUpCommand(campaign.id));

    if (!ended.ok) {
      throw new Error(
        ended.error.kind === 'no_open_session'
          ? `Campaign ${campaign.name} has no open session to end.`
          : `Campaign not found: ${campaign.id}; see list_campaigns.`
      );
    }

    return { status: 'ended', session: ended.value };
  }

  /**
   * The session the connection plays from now on. The connection drives one live session of the
   * campaign while that session is open, since opening it again would leave the turn of the first
   * one behind; a session that ended elsewhere is dropped, and the campaign's next one opens.
   */
  private async openedSession(connection: HostConnection): Promise<OpenedSession> {
    const { campaign } = connection.requireCampaign();
    const live = await this.stillOpenSession(connection);

    if (live) {
      return { campaign, session: live, resumed: true };
    }

    const opened = await this.commandBus.execute(new OpenExternalGmSessionCommand(campaign));

    if (!opened.ok) {
      throw new Error(
        `Campaign ${campaign.name} has no playable character yet: add one with import_character ` +
          '(see list_character_templates) or start_character_draft, then call open_session again.'
      );
    }

    const { session: value, title, resumed } = opened.value;
    const played = connection.open(opened.value.campaign, { session: value, title });

    return { campaign: played.campaign, session: connection.requireSession(), resumed };
  }

  /**
   * The live session the connection plays of the chosen campaign, while the session is still open;
   * one that ended elsewhere is dropped, and none is answered.
   */
  private async stillOpenSession(connection: HostConnection): Promise<HostSession | undefined> {
    const { session } = connection.requireCampaign();

    if (!session) {
      return undefined;
    }

    const { status } = await this.queryBus.execute(new GetSessionQuery(session.session.sessionId));

    if (status === 'open') {
      return session;
    }

    connection.dropSession();

    return undefined;
  }
}
