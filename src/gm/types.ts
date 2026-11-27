import type { ContextPacket } from './context/context-packet.js';
import type { PlayMode } from '#shared/core-types.js';
import type {
  FailForwardMode,
  InformationGenerosity,
  KidSafetyLevel,
  NarrationDensity,
  NpcWarmth,
  RetreatSafetyValve,
  RewardCadence,
  RollDisposition
} from '#domains/campaign/policy/types.js';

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

type BaseGmContext = {
  sessionId: string;
  playMode: PlayMode;
  checkpointLabels: string[];
  contextPacket: ContextPacket;
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
  promptBundle: Record<string, string>;
};

export type GmRunContext = BaseGmContext & {
  turnId: string;
  policyVersionId: number;
};

export type GmLifecycleContext = BaseGmContext & {
  lifecycleKind: 'session_opening' | 'session_wrap_up';
  openingKind?: 'new_session' | 'resume';
};

export type GmRuntime = {
  runTurn: (input: string, context: GmRunContext) => Promise<string>;
  runLifecycle: (input: string, context: GmLifecycleContext) => Promise<string>;
};
