import type { CombatantProfile } from '../progression-record.types';

/**
 * A combatant joined the encounter `encounterId`, active and without a place in the initiative
 * order. Recorded as `combatant_added`, with the combatant as its payload.
 */
export class CombatantAddedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatant: CombatantProfile
  ) {}
}
