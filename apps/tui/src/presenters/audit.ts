import type { AuditEntry, TurnExplanationDossier } from '@storywarden/play';

/**
 * An owner-audit entry as `/audit` and `/explain-turn` print it: an explanation whole, an event as
 * its kind, payload and visibility.
 */
function presentAuditEntry(entry: AuditEntry) {
  return 'explanationRef' in entry
    ? entry
    : { kind: entry.kind, payload: entry.payload, visibility: entry.visibility };
}

export function presentAudit(entries: AuditEntry[]): string {
  if (entries.length === 0) {
    return 'Audit: no hidden mechanics recorded yet.';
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
        message: 'No hidden or policy-relevant decisions recorded for this turn.'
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
