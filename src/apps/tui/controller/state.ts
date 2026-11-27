import { toErrorMessage } from '#shared/error-message.js';
import type { CampaignOnboarding, SessionHandle, SystemSummary } from '#use-cases/index.js';

/** One message the TUI shows, marked as GM narration or a system message. */
export type Reply = { role: 'gm' | 'system'; text: string };

export type Phase =
  | 'idle'
  | 'campaign_create:system'
  | 'campaign_create:name'
  | 'campaign_create:play_mode'
  | 'campaign_create:character'
  | 'session';

/**
 * What the one terminal is doing: nothing, a step of the campaign creation dialog, character
 * onboarding of a campaign, or a live session.
 */
export type TuiState =
  | { kind: 'idle' }
  | { kind: 'dialog'; step: 'system' }
  | { kind: 'dialog'; step: 'name'; system: SystemSummary }
  | { kind: 'dialog'; step: 'play_mode'; system: SystemSummary; name: string }
  | { kind: 'onboarding'; onboarding: CampaignOnboarding }
  | { kind: 'session'; session: SessionHandle };

/** The replies to one input, and the state to switch to when the input changes it. */
export type RouteResult = { replies: Reply[]; next?: TuiState };

export function systemReply(text: string): Reply {
  return { role: 'system', text };
}

export function gmReply(text: string): Reply {
  return { role: 'gm', text };
}

/** The system reply for an unexpected failure. */
export function errorReply(error: unknown): Reply {
  return systemReply(`Error: ${toErrorMessage(error)}`);
}

/** One system reply that leaves the state as it is. */
export function answer(text: string): RouteResult {
  return { replies: [systemReply(text)] };
}
