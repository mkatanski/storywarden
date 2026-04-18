import type { ContextPacket } from '../memory/context-packet.js';
import type { PlayMode } from '../core/types.js';
import type { FailForwardMode } from '../policy/types.js';

export type GmPolicySummary = {
  showDcs: boolean;
  failForward: FailForwardMode;
  dmStyle: string;
};

export type GmRunContext = {
  sessionId: string;
  playMode: PlayMode;
  checkpointLabels: string[];
  contextPacket: ContextPacket;
  locale: string;
  policySummary: GmPolicySummary;
  promptBundle: Record<string, string>;
};

export type GmRuntime = {
  runTurn: (input: string, context: GmRunContext) => Promise<string>;
};
