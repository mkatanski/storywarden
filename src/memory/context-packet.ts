import type { CharacterSummary, SceneState } from '../core/types.js';
import type { GmPolicySummary } from '../gm/types.js';

export type ContextPacket<TParty extends Record<string, unknown> = CharacterSummary> = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  party: TParty[];
  recap: string;
  recentDialogue: string[];
  locale: string;
  policy: GmPolicySummary;
};

export function buildContextPacket<TParty extends Record<string, unknown>>(input: {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  party: TParty[];
  recap: string;
  dialogue: string[];
  locale: string;
  policySummary: GmPolicySummary;
}): ContextPacket<TParty> {
  return {
    rules: input.rules.slice(0, 5),
    scene: input.scene,
    party: input.party,
    recap: input.recap,
    recentDialogue: input.dialogue.slice(-4),
    locale: input.locale,
    policy: input.policySummary
  };
}
