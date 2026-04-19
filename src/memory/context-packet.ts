import type { CadenceSnapshot } from '../cadence/types.js';
import type { CharacterSummary, SceneState } from '../core/types.js';
import type { GmEnginePolicy, GmPolicySummary } from '../gm/types.js';

export type ContextPacket<TParty extends Record<string, unknown> = CharacterSummary> = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CadenceSnapshot;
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
    party: input.party,
    recap: input.recap,
    recentDialogue: input.dialogue.slice(-4),
    enginePolicy: input.enginePolicy,
    policySummary: input.policySummary
  };
}
