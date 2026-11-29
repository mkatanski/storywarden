import type { Visibility } from '@storywarden/shared/domain';
import type { AuditEventEntry, OwnerAuditEntry, OwnerAuditItem } from './audit.types';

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

/**
 * The owner audit of a session or of one of its turns: its structured explanations, plus the
 * hidden events that no explanation covers (policy changes and hidden rolls, for example), newest
 * first and without public entries.
 */
export function ownerAuditOf(
  explanations: OwnerAuditEntry[],
  hiddenEvents: AuditEventEntry[]
): OwnerAuditItem[] {
  const explainedEventIds = new Set(explanations.map((entry) => entry.eventId));
  const unexplainedEvents = hiddenEvents.filter((entry) => !explainedEventIds.has(entry.eventId));

  return collectOwnerAuditEntries<OwnerAuditItem>([...explanations, ...unexplainedEvents]);
}
