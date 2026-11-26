import {
  buildTurnExplanationDossier,
  serializeTurnExplanation
} from '../../../audit/explain-turn.js';
import { collectOwnerAuditEntries, serializeOwnerAudit } from '../../../audit/turn-audit.js';
import type { AuditEventEntry, OwnerAuditEntry } from '../../../audit/types.js';
import type { Storage } from '../../../runtime/index.js';
import type { LiveCommandHandler, SessionInputResult } from '../types.js';

export type AuditCommandDeps = {
  sessionId: string;
  explanations: Storage['repos']['explanations'];
  eventLog: Storage['eventLog'];
};

export type TranscriptAuditCommandDeps = {
  sessionId: string;
  eventLog: Storage['eventLog'];
};

export type ExplainTurnCommandDeps = {
  campaignId: string;
  sessionId: string;
  campaigns: Storage['repos']['campaigns'];
  turns: Storage['repos']['turns'];
  explanations: Storage['repos']['explanations'];
};

function buildAuditOutput(entries: Array<AuditEventEntry | OwnerAuditEntry>) {
  const entriesToSerialize = collectOwnerAuditEntries(entries);

  return serializeOwnerAudit(entriesToSerialize);
}

function serializeTurnExplanationForSession(
  turns: Storage['repos']['turns'],
  explanations: Storage['repos']['explanations'],
  sessionId: string,
  selector: string,
  currentActivePolicyVersion: number
) {
  const turn =
    selector === 'latest'
      ? turns.getLatestForSession(sessionId)
      : (() => {
          const selectedTurn = turns.get(selector);

          if (!selectedTurn || selectedTurn.sessionId !== sessionId) {
            return null;
          }

          return selectedTurn;
        })();

  if (!turn) {
    return serializeTurnExplanation(null);
  }

  const dossier = buildTurnExplanationDossier({
    turn,
    currentActivePolicyVersion,
    explanations: collectOwnerAuditEntries(explanations.listByTurn(turn.id))
  });

  return serializeTurnExplanation(dossier);
}

/**
 * `/audit`: structured explanations of the session, plus the owner-audit events that have no
 * structured explanation (policy changes, for example).
 */
export function createAuditCommandHandler(deps: AuditCommandDeps): LiveCommandHandler {
  const { sessionId, explanations, eventLog } = deps;

  return () => {
    const structuredEntries = explanations.listBySession(sessionId);
    const explainedEventIds = new Set(structuredEntries.map((entry) => entry.eventId));
    const unexplainedEntries = eventLog
      .listOwnerAudit(sessionId)
      .filter((entry) => !explainedEventIds.has(entry.eventId));

    return {
      output: buildAuditOutput([...structuredEntries, ...unexplainedEntries])
    };
  };
}

/** `/audit` in a transcript: the owner-audit events of the transcript session. */
export function createTranscriptAuditCommandHandler(deps: TranscriptAuditCommandDeps) {
  const { sessionId, eventLog } = deps;

  return (): SessionInputResult => {
    return {
      output: buildAuditOutput(eventLog.listOwnerAudit(sessionId))
    };
  };
}

/** `/explain-turn [latest|<turn-id>]`: the explanation dossier of one turn of this session. */
export function createExplainTurnCommandHandler(deps: ExplainTurnCommandDeps): LiveCommandHandler {
  const { campaignId, sessionId, campaigns, turns, explanations } = deps;

  return (args) => {
    const selector = args[0] ?? 'latest';
    const campaign = campaigns.get(campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${campaignId}`);
    }

    return {
      output: serializeTurnExplanationForSession(
        turns,
        explanations,
        sessionId,
        selector,
        campaign.activePolicyVersion
      )
    };
  };
}
