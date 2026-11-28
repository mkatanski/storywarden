import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  GetOwnerAuditQuery,
  GetTurnExplanationQuery,
  type TurnExplanationDossier
} from '@storywarden/audit';
import { CampaignRepository } from '@storywarden/campaigns';
import type { SessionContext } from '@storywarden/shared/domain';
import type { AuditEntry } from '../api/views.types';

/** The owner audit of one session: its hidden mechanics and the explanation of a turn. */
export type SessionAudit = {
  getAudit: () => Promise<AuditEntry[]>;
  explainTurn: (selector: string) => Promise<TurnExplanationDossier | null>;
};

/** Hands out the owner audit of each session, which audit's queries answer. */
@Injectable()
export class SessionAudits {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly queryBus: QueryBus
  ) {}

  /** The owner audit of `session`. */
  forSession(session: SessionContext): SessionAudit {
    return {
      getAudit: () => this.queryBus.execute(new GetOwnerAuditQuery(session)),
      explainTurn: (selector) => this.explainTurn(session, selector)
    };
  }

  /**
   * The explanation dossier of one turn of the session, `latest` or a turn id, against the
   * campaign's active policy version; null when the session has no such turn.
   */
  private async explainTurn(
    session: SessionContext,
    selector: string
  ): Promise<TurnExplanationDossier | null> {
    const campaign = this.campaigns.get(session.campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${session.campaignId}`);
    }

    return await this.queryBus.execute(
      new GetTurnExplanationQuery(session, selector, campaign.activePolicyVersion)
    );
  }
}
