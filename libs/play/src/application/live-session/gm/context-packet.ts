import type { CombatSnapshotReadModel } from '@storywarden/combat';
import type { CharacterSummary } from '@storywarden/characters';
import type { SceneState, GmEnginePolicy, GmPolicySummary } from '@storywarden/campaigns';
import type { NarrativeContextPacket } from '@storywarden/narrative';

export type ContextPacket<TParty extends Record<string, unknown> = CharacterSummary> = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CombatSnapshotReadModel;
  narrative: NarrativeContextPacket;
  party: TParty[];
  recap: string;
  recentDialogue: string[];
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
};

export function buildContextPacket<TParty extends Record<string, unknown>>(input: {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CombatSnapshotReadModel;
  narrative: NarrativeContextPacket;
  party: TParty[];
  recap: string;
  dialogue: string[];
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
}): ContextPacket<TParty> {
  return {
    rules: input.rules.slice(0, 5),
    scene: input.scene,
    cadence: input.cadence,
    narrative: input.narrative,
    party: input.party,
    recap: input.recap,
    recentDialogue: input.dialogue.slice(-4),
    enginePolicy: input.enginePolicy,
    policySummary: input.policySummary
  };
}
