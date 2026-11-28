/** What `narrative_ref_registered` records: the ref as registered, and the metadata it was given. */
export type NarrativeRefRegisteredPayload = {
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  status: 'active' | 'retired';
  metadata: Record<string, unknown>;
};

/** An NPC or location ref was registered, or refreshed, in the campaign `campaignId`. */
export class NarrativeRefRegisteredEvent {
  constructor(
    readonly campaignId: string,
    readonly payload: NarrativeRefRegisteredPayload
  ) {}
}
