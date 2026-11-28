import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { GetTurnExplanationQuery, type TurnExplanationDossier } from '@storywarden/audit';
import { GetCampaignQuery } from '@storywarden/campaigns';
import { ExplainTurnQuery } from './explain-turn.query';

/**
 * Reads the campaign's active policy version, which audit cannot read, then asks audit for the
 * turn's dossier against it. A campaign without a row fails with `Missing campaign: <id>`.
 */
@QueryHandler(ExplainTurnQuery)
export class ExplainTurnHandler implements IQueryHandler<ExplainTurnQuery> {
  constructor(private readonly queryBus: QueryBus) {}

  async execute({ session, selector }: ExplainTurnQuery): Promise<TurnExplanationDossier | null> {
    const campaign = await this.queryBus.execute(new GetCampaignQuery(session.campaignId));

    if (!campaign) {
      throw new Error(`Missing campaign: ${session.campaignId}`);
    }

    return await this.queryBus.execute(
      new GetTurnExplanationQuery(session, selector, campaign.activePolicyVersion)
    );
  }
}
