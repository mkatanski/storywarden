import type { ContextPacket } from './context/context-packet.js';
import type { PlayMode } from '#domains/campaign/types.js';
import type { GmEnginePolicy, GmPolicySummary } from '#domains/campaign/policy/types.js';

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
