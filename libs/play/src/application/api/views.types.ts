import type { AuditEventEntry, OwnerAuditEntry } from '@storywarden/audit';
import type { GmEnginePolicy, GmPolicySummary, PlayMode } from '@storywarden/campaigns';
import type { CharacterCollectionsReconciliation } from '@storywarden/characters';

export type SystemSummary = {
  id: string;
  version: string;
  displayName: string;
  defaultLocale: string;
  supportedLocales: string[];
};
export type CampaignInfo = {
  id: string;
  name: string;
  systemModuleId: string;
  systemModuleVersion: string;
  playMode: PlayMode;
};
export type CampaignSummary = CampaignInfo & {
  latestSession: { title: string; status: string } | null;
};
export type SessionInfo = { id: string; title: string };
export type Narration = { text: string };
export type CharacterDraftView = {
  draftId: string;
  currentStepId: string | null;
  nextPrompt: string | null;
  /** The options of the step the draft waits at, by the ids an answer names. */
  options: { id: string; label: string }[];
};
export type DraftChoiceOutcome =
  { status: 'continued'; draft: CharacterDraftView } | { status: 'completed'; characterId: string };
/**
 * A reloaded character, and what the reload changed in its owned collection because the reloaded
 * sheet no longer allows it: the items moved back to carried and the powers unprepared, each with
 * the pinned module's reason.
 */
export type CharacterReloaded = {
  characterId: string;
  displayName: string;
} & CharacterCollectionsReconciliation;
export type RuleHit = { title: string };
export type CheckpointInfo = { id: string; label: string };
export type ActivePolicyView = {
  version: number;
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
};
export type AuditEntry = OwnerAuditEntry | AuditEventEntry;
export type CampaignDraftResult = {
  title: string;
  slug: string;
  files: string[];
  canonPromoted: boolean;
  canonEntryId?: string;
};
export type SessionEndResult =
  | { kind: 'wrapped_up'; wrapUp: Narration }
  | { kind: 'wrap_up_failed'; message: string }
  | { kind: 'already_ended' };
