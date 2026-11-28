/** The encounter `encounterId` of the session ended. Recorded as `combat_ended`. */
export class CombatEndedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string
  ) {}
}
