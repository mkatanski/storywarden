// Public API of the audit domain. Code outside src/domains/audit/ imports only from here.
export { createEventLog } from './event-log.js';
export { buildTurnExplanationDossier, serializeTurnExplanation } from './explain-turn.js';
export { createExplanationRepository } from './explanation-repository.js';
export { collectOwnerAuditEntries, serializeOwnerAudit } from './turn-audit.js';
export { createTurnRepository } from './turn-repository.js';
export type { AuditEventEntry, OwnerAuditEntry, TurnExplanationDossier } from './types.js';
