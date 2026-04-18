import type { CharacterSummary, SceneState } from '../core/types.js';
import type { GmPolicySummary } from '../gm/types.js';

export type ContextPacket = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  party: CharacterSummary[];
  recap: string;
  recentDialogue: string[];
  locale: string;
  policy: GmPolicySummary;
};

export function buildContextPacket(input: {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  party: CharacterSummary[];
  recap: string;
  dialogue: string[];
  locale: string;
  policySummary: GmPolicySummary;
}): ContextPacket {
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
