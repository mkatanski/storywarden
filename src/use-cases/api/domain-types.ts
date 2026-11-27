// Domain types that appear in the use-cases contract, re-exported so apps never import a domain.
export type { CharacterSummary } from '#domains/actors/index.js';
export type {
  AuditEventEntry,
  OwnerAuditEntry,
  TurnExplanationDossier
} from '#domains/audit/index.js';
export type {
  GmEnginePolicy,
  GmPolicySummary,
  PlayMode,
  PolicyDiffEntry
} from '#domains/campaign/index.js';
