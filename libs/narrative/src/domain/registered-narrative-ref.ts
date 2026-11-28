import { AggregateRoot } from '@storywarden/shared/domain';
import { NarrativeRefRegisteredEvent } from './events/narrative-ref-registered.event';
import { NarrativeLifecycleError } from './narrative-lifecycle.error';
import type { NarrativeRefRow } from './narrative-ref.types';
import type { RegisterNarrativeRefInput } from './narrative-state.types';

/** What a registered ref stores. */
export type RegisteredNarrativeRefData = Omit<NarrativeRefRow, 'createdAt' | 'updatedAt'>;

/**
 * An NPC or location a campaign registered, so narrative state can name it as a typed ref: one
 * per campaign, ref kind and ref id, and its id is `<refKind>:<refId>`. Registering it again
 * refreshes its display name and metadata. A retired ref no longer resolves, and registering it
 * again does not revive it.
 */
export class RegisteredNarrativeRef extends AggregateRoot<NarrativeRefRegisteredEvent> {
  private constructor(private data: RegisteredNarrativeRefData) {
    super(`${data.refKind}:${data.refId}`);
  }

  static restore(data: RegisteredNarrativeRefData): RegisteredNarrativeRef {
    return new RegisteredNarrativeRef({ ...data });
  }

  /** Registers an active ref in the campaign `campaignId`. */
  static register(campaignId: string, input: RegisterNarrativeRefInput): RegisteredNarrativeRef {
    const metadata = input.metadata ?? {};
    const ref = new RegisteredNarrativeRef({
      campaignId,
      refKind: input.refKind,
      refId: input.refId,
      displayName: input.displayName,
      status: 'active',
      metadataJson: JSON.stringify(metadata)
    });

    ref.apply(ref.registeredEvent(input.displayName, metadata));
    return ref;
  }

  get status(): RegisteredNarrativeRefData['status'] {
    return this.data.status;
  }

  /** Sets the display name and metadata of an active ref; a retired ref stays retired. */
  refresh(input: Pick<RegisterNarrativeRefInput, 'displayName' | 'metadata'>): void {
    if (this.data.status === 'retired') {
      throw NarrativeLifecycleError.retiredRef(this.data.refKind, this.data.refId);
    }

    this.apply(this.registeredEvent(input.displayName, input.metadata ?? {}));
  }

  /** The ref as its repository stores it. */
  toData(): RegisteredNarrativeRefData {
    return { ...this.data };
  }

  protected onNarrativeRefRegisteredEvent(event: NarrativeRefRegisteredEvent): void {
    const { displayName, status, metadata } = event.payload;

    this.data = { ...this.data, displayName, status, metadataJson: JSON.stringify(metadata) };
  }

  private registeredEvent(
    displayName: string,
    metadata: Record<string, unknown>
  ): NarrativeRefRegisteredEvent {
    return new NarrativeRefRegisteredEvent(this.data.campaignId, {
      refKind: this.data.refKind,
      refId: this.data.refId,
      displayName,
      status: 'active',
      metadata
    });
  }
}
