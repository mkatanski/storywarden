import type { AuditEntry, TurnExplanationDossier } from '@storywarden/play';

/**
 * An owner-audit entry as `/audit` and `/explain-turn` print it: an explanation whole, an event (a
 * roll, public or hidden, or another hidden event) as its kind, the turn it belongs to, its payload
 * and its visibility. Both carry the turn's id, which
 * `/explain-turn <turn-id>` takes; an event of no turn, such as a policy change, leaves it out.
 */
function presentAuditEntry(entry: AuditEntry) {
  if ('explanationRef' in entry) {
    return entry;
  }

  const { kind, turnId, payload, visibility } = entry;

  return turnId === null ? { kind, payload, visibility } : { kind, turnId, payload, visibility };
}

export function presentAudit(entries: AuditEntry[]): string {
  if (entries.length === 0) {
    return 'Audit: no rolls or hidden mechanics recorded yet.';
  }

  return `Audit: ${JSON.stringify(entries.map(presentAuditEntry), null, 2)}`;
}

export function presentTurnExplanation(dossier: TurnExplanationDossier | null): string {
  if (!dossier) {
    return 'Explain turn: no recorded turn found.';
  }

  if (dossier.audit.length === 0) {
    return `Explain turn: ${JSON.stringify(
      {
        ...dossier,
        message: 'No rolls, hidden mechanics or policy-relevant decisions recorded for this turn.'
      },
      null,
      2
    )}`;
  }

  return `Explain turn: ${JSON.stringify(
    { ...dossier, audit: dossier.audit.map(presentAuditEntry) },
    null,
    2
  )}`;
}
