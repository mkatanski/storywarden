import type { InitiativeOrderEntry } from '../progression-record.types';

/**
 * The encounter `encounterId` has a new initiative order: each combatant takes its entry's place,
 * and a combatant without an entry has none. Recorded as `initiative_order_set`.
 */
export class InitiativeOrderSetEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly order: readonly InitiativeOrderEntry[]
  ) {}
}
