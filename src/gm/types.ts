import type { ContextPacket } from '../memory/context-packet.js';
import type { PlayMode } from '../core/types.js';
import type {
  FailForwardMode,
  InformationGenerosity,
  KidSafetyLevel,
  NarrationDensity,
  NpcWarmth,
  RetreatSafetyValve,
  RewardCadence,
  RollDisposition
} from '../policy/types.js';

export type GmPolicySummary = {
  version: number;
  rollDisposition: RollDisposition;
  failForward: FailForwardMode;
  informationGenerosity: InformationGenerosity;
  retreatSafetyValve: RetreatSafetyValve;
  rewardCadence: RewardCadence;
  narrationDensity: NarrationDensity;
  npcWarmth: NpcWarmth;
  kidSafetyLevel: KidSafetyLevel;
};

export type GmEnginePolicy = {
  locale: string;
  showDcs: boolean;
  allowHiddenRolls: boolean;
};

export type GmRunContext = {
  sessionId: string;
  turnId?: string;
  policyVersionId?: number;
  lifecycleKind?: 'session_opening';
  openingKind?: 'new_session' | 'resume';
  playMode: PlayMode;
  checkpointLabels: string[];
  contextPacket: ContextPacket;
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
  promptBundle: Record<string, string>;
};

export type GmRuntime = {
  runTurn: (input: string, context: GmRunContext) => Promise<string>;
};
