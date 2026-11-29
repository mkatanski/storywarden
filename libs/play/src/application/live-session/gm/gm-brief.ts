import type { ContextPacket } from './context-packet';
import type { GmLifecycleContext, GmRunContext } from './gm.types';
import { buildGmLifecycleInstructions, buildGmTurnInstructions } from './instructions';

/** What a GM is asked to narrate: a free-text turn, or the session's opening or wrap-up. */
export type GmBriefKind = 'turn' | GmLifecycleContext['lifecycleKind'];

/**
 * What a GM narrates one step of a session from. One builder makes it for every GM: the internal GM
 * renders it into its model input (`renderGmInput`), and an external GM receives it as it is.
 */
export type GmBrief = {
  readonly kind: GmBriefKind;
  /**
   * The standing instructions: the GM contract, the play mode, the campaign's and the module's
   * prompt fragments, the engine policy and the policy summary, and for the opening or the wrap-up
   * its kind.
   */
  readonly instructions: string;
  /** The state of the session the GM narrates from. */
  readonly contextPacket: ContextPacket;
  /** The locale the GM narrates in, when the policy names one. */
  readonly locale?: string;
  /** What the GM answers: the player's input, or what the opening or the wrap-up asks for. */
  readonly request: string;
};

const OPENING_REQUESTS = {
  new_session: 'Open the next session of the campaign and set the immediate situation.',
  resume: 'Reconnect to the already-open session and brief the player before their next move.'
};

const WRAP_UP_REQUEST =
  'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.';

function localeOf({ enginePolicy }: Pick<GmRunContext, 'enginePolicy'>) {
  return enginePolicy.locale.length > 0 ? { locale: enginePolicy.locale } : {};
}

/** The brief of a free-text turn: the GM answers the player's input. */
export function buildGmTurnBrief(context: GmRunContext, playerInput: string): GmBrief {
  return {
    kind: 'turn',
    instructions: buildGmTurnInstructions(context),
    contextPacket: context.contextPacket,
    ...localeOf(context),
    request: playerInput
  };
}

/**
 * The brief of the session's opening, which opens a new session or reconnects to a resumed one, or
 * of its wrap-up.
 */
export function buildGmLifecycleBrief(context: GmLifecycleContext): GmBrief {
  return {
    kind: context.lifecycleKind,
    instructions: buildGmLifecycleInstructions(context),
    contextPacket: context.contextPacket,
    ...localeOf(context),
    request:
      context.lifecycleKind === 'session_wrap_up'
        ? WRAP_UP_REQUEST
        : OPENING_REQUESTS[context.openingKind ?? 'new_session']
  };
}
