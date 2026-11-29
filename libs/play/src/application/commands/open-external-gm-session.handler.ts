import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { StartSessionCommand } from '@storywarden/campaigns';
import { ListCharactersQuery } from '@storywarden/characters';
import type { NoPlayableCharacter, UseCaseResult } from '../api/results.types';
import { campaignContextOf } from '../play-contexts';
import {
  OpenExternalGmSessionCommand,
  type OpenedExternalGmSession
} from './open-external-gm-session.command';
import { OpenLiveSessionCommand } from './open-live-session.command';

/**
 * Checks that the campaign has a playable character, picks up its open session or starts its next
 * one (campaigns' `StartSessionCommand`), then opens that session for an external GM
 * (`OpenLiveSessionCommand` with `gm: 'external'`), which runs its startup step. A session that
 * fails to open stays open, so the next attempt picks it up.
 */
@CommandHandler(OpenExternalGmSessionCommand)
export class OpenExternalGmSessionHandler implements ICommandHandler<OpenExternalGmSessionCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  async execute({
    campaign
  }: OpenExternalGmSessionCommand): Promise<
    UseCaseResult<OpenedExternalGmSession, NoPlayableCharacter>
  > {
    const campaignContext = campaignContextOf(campaign);
    const playable = await this.queryBus.execute(
      new ListCharactersQuery(campaignContext, 'playable')
    );

    if (playable.length === 0) {
      return { ok: false, error: { kind: 'no_playable_character', campaignId: campaign.id } };
    }

    const { sessionId, title, resumed } = await this.commandBus.execute(
      new StartSessionCommand(campaignContext)
    );
    const opened = await this.commandBus.execute(
      new OpenLiveSessionCommand({
        campaignId: campaign.id,
        sessionId,
        sessionTitle: title,
        gm: 'external'
      })
    );

    return { ok: true, value: { ...opened, resumed } };
  }
}
