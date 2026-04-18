import type { AuditEventEntry } from './types.js';

export function collectOwnerAuditEntries(events: AuditEventEntry[]) {
  return events.filter((event) => event.visibility !== 'public');
}

export function serializeOwnerAudit(entries: AuditEventEntry[]) {
  if (entries.length === 0) {
    return 'Audit: no hidden mechanics recorded yet.';
  }

  return `Audit: ${JSON.stringify(entries, null, 2)}`;
}
