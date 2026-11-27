import type { AuditEventEntry, OwnerAuditEntry } from './types.js';
import type { Visibility } from '#shared/visibility.js';

function getCreatedAt(entry: { createdAt?: string | null }) {
  return typeof entry.createdAt === 'string' ? entry.createdAt : null;
}

function compareOwnerAuditEntries(
  left: { createdAt?: string | null; eventId?: number },
  right: { createdAt?: string | null; eventId?: number }
) {
  const leftCreatedAt = getCreatedAt(left);
  const rightCreatedAt = getCreatedAt(right);

  if (leftCreatedAt === null && rightCreatedAt === null) {
    return 0;
  }

  if (leftCreatedAt === null) {
    return 1;
  }

  if (rightCreatedAt === null) {
    return -1;
  }

  const createdAtComparison = rightCreatedAt.localeCompare(leftCreatedAt);

  if (createdAtComparison !== 0) {
    return createdAtComparison;
  }

  const leftEventId = typeof left.eventId === 'number' ? left.eventId : null;
  const rightEventId = typeof right.eventId === 'number' ? right.eventId : null;

  if (leftEventId === null && rightEventId === null) {
    return 0;
  }

  if (leftEventId === null) {
    return 1;
  }

  if (rightEventId === null) {
    return -1;
  }

  return rightEventId - leftEventId;
}

export function collectOwnerAuditEntries<
  T extends { visibility: Visibility; createdAt?: string | null; eventId?: number }
>(entries: T[]) {
  return entries.filter((entry) => entry.visibility !== 'public').sort(compareOwnerAuditEntries);
}

function isStructuredOwnerAuditEntry(
  entry: AuditEventEntry | OwnerAuditEntry
): entry is OwnerAuditEntry {
  return 'explanationRef' in entry;
}

export function serializeOwnerAudit(entries: Array<AuditEventEntry | OwnerAuditEntry>) {
  if (entries.length === 0) {
    return 'Audit: no hidden mechanics recorded yet.';
  }

  return `Audit: ${JSON.stringify(
    entries.map((entry) =>
      isStructuredOwnerAuditEntry(entry)
        ? entry
        : {
            kind: entry.kind,
            payload: entry.payload,
            visibility: entry.visibility
          }
    ),
    null,
    2
  )}`;
}
