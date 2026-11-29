import { Injectable } from '@nestjs/common';
import { CombatantRemoval } from '@storywarden/characters';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { CombatSessionRepository } from './ports/combat-session.repository';
import { requireTurn } from './require-turn';

/**
 * Takes a subject out of an encounter of the call's session, for characters' removal of an
 * encounter entity through its `CombatantRemoval` port. The session's combat detaches the
 * subject's combatants, and saving it appends one `combatants_detached` progression record of the
 * turn in progress, which also takes them and their action slots out of the projected state.
 *
 * It runs inside the removal's transaction and awaits nothing, so no other tool call can change
 * the session between the load and the save. It publishes nothing: characters' own events record
 * the removal that caused it, as with every change made inside another context's open transaction.
 */
@Injectable()
export class CombatantRemover extends CombatantRemoval {
  constructor(private readonly sessions: CombatSessionRepository) {
    super();
  }

  override removeSubjectCombatants(
    session: SessionContext,
    encounterId: string,
    subject: RuntimeSubjectRef
  ): string[] {
    const combat = this.sessions.load(session.sessionId);
    const detachedIds = combat.detachSubjectCombatants(encounterId, subject);

    if (detachedIds.length > 0) {
      this.sessions.save(combat, requireTurn(session));
    }

    return detachedIds;
  }
}
