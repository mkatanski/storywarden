import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { AgentRuntime } from '@storywarden/core/ai';
import type { CampaignDraftResult } from '../api/views.types';
import { GetCampaignDraftBriefQuery } from '../queries/get-campaign-draft-brief.query';
import { generateCampaignDraft } from '../studio/draft-agent';
import { DraftCampaignCommand } from './draft-campaign.command';
import { SubmitCampaignDraftCommand } from './submit-campaign-draft.command';

/**
 * The studio's own path through the brief and the submission that an external model takes: the
 * brief (`GetCampaignDraftBriefQuery`), the draft agent on the configured runtime, then
 * `SubmitCampaignDraftCommand`, which checks, writes and logs the draft.
 */
@CommandHandler(DraftCampaignCommand)
export class DraftCampaignHandler implements ICommandHandler<DraftCampaignCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly agentRuntime: AgentRuntime
  ) {}

  async execute({ session, theme }: DraftCampaignCommand): Promise<CampaignDraftResult> {
    const brief = await this.queryBus.execute(new GetCampaignDraftBriefQuery(session, theme));
    const draft = await generateCampaignDraft(this.agentRuntime, brief);

    return this.commandBus.execute(new SubmitCampaignDraftCommand(session, theme, draft));
  }
}
