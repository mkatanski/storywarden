import type { NarrativeThread } from '../../domain/narrative-thread';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';

/** The story threads of every campaign, each with its subject and target refs. */
export abstract class NarrativeThreadRepository {
  abstract get(id: string): NarrativeThreadRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): NarrativeThreadRow[];
  abstract load(id: string): NarrativeThread | null;
  /** Stores a thread just opened. */
  abstract add(thread: NarrativeThread): void;
  /** Stores the title, summary, promotion and status of a stored thread. */
  abstract save(thread: NarrativeThread): void;
}
