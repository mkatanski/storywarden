/** Combat started in the session as the encounter `encounterId`. Recorded as `combat_started`. */
export class CombatStartedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string
  ) {}
}
