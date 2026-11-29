/** How the session's opening is narrated: a new session, or a session resumed while open. */
export type OpeningKind = 'new_session' | 'resume';

/**
 * A step of the session's lifecycle that the GM began and has not recorded or failed yet: the
 * opening, of the kind it was begun with, or the wrap-up.
 */
export type LifecycleStep =
  | { readonly kind: 'session_opening'; readonly openingKind: OpeningKind }
  | { readonly kind: 'session_wrap_up' };

/** The step of `kind`, of the steps a live session can have begun. */
export type LifecycleStepOf<K extends LifecycleStep['kind']> = Extract<LifecycleStep, { kind: K }>;
