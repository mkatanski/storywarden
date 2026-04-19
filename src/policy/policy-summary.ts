import type { GmEnginePolicy, GmPolicySummary } from '../gm/types.js';
import type { CampaignPolicy } from './types.js';

export function buildGmEnginePolicy(policy: CampaignPolicy): GmEnginePolicy {
  return {
    locale: policy.engine.locale,
    showDcs: policy.engine.showDcs,
    allowHiddenRolls: policy.engine.allowHiddenRolls
  };
}

export function buildGmPolicySummary(policy: CampaignPolicy): GmPolicySummary {
  return {
    version: policy.version,
    rollDisposition: policy.judgment.rollDisposition,
    failForward: policy.judgment.failForward,
    informationGenerosity: policy.judgment.informationGenerosity,
    retreatSafetyValve: policy.judgment.retreatSafetyValve,
    rewardCadence: policy.judgment.rewardCadence,
    narrationDensity: policy.tone.narrationDensity,
    npcWarmth: policy.tone.npcWarmth,
    kidSafetyLevel: policy.tone.kidSafetyLevel
  };
}
