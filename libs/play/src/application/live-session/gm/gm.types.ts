import type { ContextPacket } from './context-packet';
import type { PlayMode, GmEnginePolicy, GmPolicySummary } from '@storywarden/campaigns';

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
