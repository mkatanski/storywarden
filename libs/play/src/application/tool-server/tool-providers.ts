import { ChecksTools, DiceTools } from '@storywarden/checks';
import {
  CharacterTools,
  EffectTools,
  EncounterEntityTools,
  OwnedItemTools,
  PowerTools,
  RecoveryTools,
  RuntimeStateTools
} from '@storywarden/characters';
import { CombatTools } from '@storywarden/combat';
import { SceneTools } from '@storywarden/campaigns';
import { NarrativeInfluenceTools, NarrativeStateTools } from '@storywarden/narrative';
import { RulesTools } from '@storywarden/rules';

/**
 * Every tool class, in registration order; `tools/list` returns their tools in this order. Each
 * class is a provider of its context's module. `tool-providers.spec.ts` pins the order; the
 * `tools/list` snapshot sorts by name and pins only the contracts.
 */
export const TOOL_PROVIDERS = [
  DiceTools,
  RulesTools,
  CharacterTools,
  SceneTools,
  OwnedItemTools,
  PowerTools,
  EncounterEntityTools,
  RuntimeStateTools,
  EffectTools,
  RecoveryTools,
  NarrativeStateTools,
  NarrativeInfluenceTools,
  CombatTools,
  ChecksTools
] as const;
