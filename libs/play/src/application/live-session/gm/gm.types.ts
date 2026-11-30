import type { ContextPacket } from './context-packet';
import type { PlayMode, GmEnginePolicy, GmPolicySummary } from '@storywarden/campaigns';
import type { CheckProfile } from '@storywarden/checks';

/** What the GM is told of one resolution profile of the pinned module. */
export type GmResolutionProfile = Pick<CheckProfile, 'id' | 'kind' | 'parameters'>;

type BaseGmContext = {
  sessionId: string;
  playMode: PlayMode;
  checkpointLabels: string[];
  contextPacket: ContextPacket;
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
  promptBundle: Record<string, string>;
  /** The pinned module's resolution profiles, which the resolve tools name. */
  resolutionProfiles: readonly GmResolutionProfile[];
};

/** The GM context of a free-text turn. */
export type GmRunContext = BaseGmContext;

export type GmLifecycleContext = BaseGmContext & {
  lifecycleKind: 'session_opening' | 'session_wrap_up';
  openingKind?: 'new_session' | 'resume';
};
