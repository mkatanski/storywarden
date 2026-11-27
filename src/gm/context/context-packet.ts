import type { CadenceSnapshot } from '#domains/cadence/types.js';
import type { CharacterSummary } from '#domains/actors/characters/types.js';
import type { SceneState } from '#domains/campaign/sessions/types.js';
import type { GmEnginePolicy, GmPolicySummary } from '#domains/campaign/policy/types.js';
import type { NarrativeContextPacket } from '#domains/narrative/context-service.js';

export type ContextPacket<TParty extends Record<string, unknown> = CharacterSummary> = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CadenceSnapshot;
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
  cadence: CadenceSnapshot;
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
