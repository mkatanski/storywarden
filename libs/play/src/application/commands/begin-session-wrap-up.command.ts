import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmBrief } from '../live-session/gm/gm-brief';

/** A wrap-up begun, with the brief its GM narrates from, or none for a session already closed. */
export type BegunSessionWrapUp = { kind: 'already_ended' } | { kind: 'begun'; brief: GmBrief };

/**
 * Begin the wrap-up of the live session's session: log that it started and return its GM brief.
 * A closed session ends once: for it, nothing is written. The wrap-up runs outside any turn, so a
 * begun turn in progress refuses it and an implicit one ends first.
 */
export class BeginSessionWrapUpCommand extends Command<BegunSessionWrapUp> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
