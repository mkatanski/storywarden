import type { Visibility } from '@storywarden/shared/domain';
import type { AuditEventEntry, OwnerAuditEntry, OwnerAuditItem } from './audit.types';
import { ROLL_EVENT_KINDS } from './roll-events';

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

/**
 * Whether the owner audit lists an entry: anything the players do not see, and every roll (an
 * event of `ROLL_EVENT_KINDS`), public ones too. An explanation has no `kind`, so only its
 * visibility counts.
 */
export function isInOwnerAudit(entry: { visibility: Visibility; kind?: string }): boolean {
  return (
    entry.visibility !== 'public' ||
    (entry.kind !== undefined && ROLL_EVENT_KINDS.includes(entry.kind))
  );
}

/** The entries the owner audit lists (`isInOwnerAudit`), newest first. */
export function collectOwnerAuditEntries<
  T extends { visibility: Visibility; kind?: string; createdAt?: string | null; eventId?: number }
>(entries: T[]) {
  return entries.filter(isInOwnerAudit).sort(compareOwnerAuditEntries);
}

/**
 * The owner audit of a session or of one of its turns: its structured explanations, plus the
 * events no explanation covers that the owner audit lists: every roll with its seed, whatever its
 * visibility, and every other event the players do not see (policy changes and implicit turns,
 * for example). Newest first, without any other public entry.
 */
export function ownerAuditOf(
  explanations: OwnerAuditEntry[],
  events: AuditEventEntry[]
): OwnerAuditItem[] {
  const explainedEventIds = new Set(explanations.map((entry) => entry.eventId));
  const unexplainedEvents = events.filter((entry) => !explainedEventIds.has(entry.eventId));

  return collectOwnerAuditEntries<OwnerAuditItem>([...explanations, ...unexplainedEvents]);
}
