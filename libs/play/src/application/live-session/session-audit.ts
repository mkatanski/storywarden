import { Injectable } from '@nestjs/common';
import {
  buildTurnExplanationDossier,
  collectOwnerAuditEntries,
  EventLogRepository,
  ExplanationRepository,
  TurnRepository,
  type TurnExplanationDossier
} from '@storywarden/audit';
import { CampaignRepository } from '@storywarden/campaigns';
import type { AuditEntry } from '../api/views.types';

/** The owner audit of one session: its hidden mechanics and the explanation of a turn. */
export type SessionAudit = {
  getAudit: () => AuditEntry[];
  explainTurn: (selector: string) => TurnExplanationDossier | null;
};

/** Hands out the owner audit of each session. */
@Injectable()
export class SessionAudits {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly turns: TurnRepository,
    private readonly explanations: ExplanationRepository,
    private readonly eventLog: EventLogRepository
  ) {}

  /** The owner audit of the session `sessionId` of the campaign `campaignId`. */
  forSession(campaignId: string, sessionId: string): SessionAudit {
    const { campaigns, turns, explanations, eventLog } = this;

    /** `latest`, or a turn id of this session; anything else finds no turn. */
    function findTurn(selector: string) {
      if (selector === 'latest') {
        return turns.getLatestForSession(sessionId);
      }

      const turn = turns.get(selector);

      return turn && turn.sessionId === sessionId ? turn : null;
    }

    /**
     * Structured explanations of the session, plus the owner-audit events that have no structured
     * explanation (policy changes, for example), newest first and without public entries.
     */
    function getAudit(): AuditEntry[] {
      const structuredEntries = explanations.listBySession(sessionId);
      const explainedEventIds = new Set(structuredEntries.map((entry) => entry.eventId));
      const unexplainedEntries = eventLog
        .listOwnerAudit(sessionId)
        .filter((entry) => !explainedEventIds.has(entry.eventId));

      return collectOwnerAuditEntries<AuditEntry>([...structuredEntries, ...unexplainedEntries]);
    }

    /** The explanation dossier of one turn of this session, or null when there is no such turn. */
    function explainTurn(selector: string): TurnExplanationDossier | null {
      const campaign = campaigns.get(campaignId);

      if (!campaign) {
        throw new Error(`Missing campaign: ${campaignId}`);
      }

      const turn = findTurn(selector);

      if (!turn) {
        return null;
      }

      return buildTurnExplanationDossier({
        turn,
        currentActivePolicyVersion: campaign.activePolicyVersion,
        explanations: collectOwnerAuditEntries(explanations.listByTurn(turn.id))
      });
    }

    return { getAudit, explainTurn };
  }
}
