import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { GetSessionQuery } from '@storywarden/campaigns';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { toCampaignInfo } from '../../application/campaign-info';
import { OpenExternalGmSessionCommand } from '../../application/commands/open-external-gm-session.command';
import { campaignInfoSchema, characterDraftSchema, sessionInfoSchema } from './dto/host.dto';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';
import { toSessionInfo } from './host-views';

const openSessionInput = z.object({});

const openSessionOutput = z.object({
  campaign: campaignInfoSchema,
  session: sessionInfoSchema.extend({
    /** False for a session started now, true for the open session picked up. */
    resumed: z.boolean()
  })
});

const getPlayStatusInput = z.object({});

const getPlayStatusOutput = z.object({
  campaign: campaignInfoSchema.nullable(),
  session: sessionInfoSchema.nullable(),
  characterDraft: characterDraftSchema.nullable()
});

/**
 * The host tools for the session the connection plays: open it, and show what the connection plays.
 * Opening runs the session's startup and binds every session tool to it; the client's model then
 * drives it as an external GM, so a session tool that writes, called outside a turn, runs in an
 * implicit turn.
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
      "Open the chosen campaign's session: its open session, or its next one. The campaign needs " +
      'a playable character. Every other session tool needs an open session.',
    input: openSessionInput,
    output: openSessionOutput
  })
  async openSession(
    _input: z.output<typeof openSessionInput>,
    connection: HostConnection
  ): Promise<z.output<typeof openSessionOutput>> {
    const { campaign, session } = connection.requireCampaign();

    // The connection drives one live session of the campaign while that session is open; opening it
    // again would leave the turn of the first one behind. A session that ended elsewhere is
    // dropped, and the campaign's next one opens.
    if (session) {
      const { status } = await this.queryBus.execute(
        new GetSessionQuery(session.session.sessionId)
      );

      if (status === 'open') {
        return {
          campaign: toCampaignInfo(campaign),
          session: { id: session.session.sessionId, title: session.title, resumed: true }
        };
      }

      connection.dropSession();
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

    return {
      campaign: toCampaignInfo(played.campaign),
      session: { id: value.sessionId, title, resumed }
    };
  }

  @HostTool({
    name: 'get_play_status',
    description:
      'Show what this connection plays: the chosen campaign, its open session and the character ' +
      'draft in progress, each null when there is none.',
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
}
