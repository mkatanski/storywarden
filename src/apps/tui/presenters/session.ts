import type {
  ActivePolicyView,
  CheckpointInfo,
  PolicyDiffEntry,
  RuleHit
} from '#use-cases/index.js';

export function presentRuleHit(hit: RuleHit | null, query: string): string {
  return hit ? `Rule: ${hit.title} (${query})` : 'Rule: not found';
}

export function presentCheckpoint(checkpoint: CheckpointInfo): string {
  return `Checkpoint saved: ${checkpoint.label}`;
}

export function presentPolicyShown(view: ActivePolicyView): string {
  return `Policy v${view.version} (active):\n${JSON.stringify(
    {
      version: view.version,
      enginePolicy: view.enginePolicy,
      policySummary: view.policySummary
    },
    null,
    2
  )}`;
}

export function presentPolicyDiff(
  fromVersion: number,
  toVersion: number,
  diff: PolicyDiffEntry[]
): string {
  return `Policy diff ${fromVersion} -> ${toVersion}:\n${JSON.stringify(diff, null, 2)}`;
}

export function presentPolicyDraft(draft: { version: number }): string {
  return `Policy draft created: v${draft.version}`;
}

export function presentPolicyActivated(version: number): string {
  return `Policy v${version} activated for the next turn.`;
}
