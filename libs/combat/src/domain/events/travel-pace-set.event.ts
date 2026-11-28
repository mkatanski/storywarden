/**
 * The session travels at the pace `paceId`, as the travel `travelStateId`, which ends the travel
 * that was active before it. Recorded as `travel_pace_set`.
 */
export class TravelPaceSetEvent {
  constructor(
    readonly sessionId: string,
    readonly travelStateId: string,
    readonly paceId: string
  ) {}
}
