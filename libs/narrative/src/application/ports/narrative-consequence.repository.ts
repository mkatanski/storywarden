import type { NarrativeConsequence } from '../../domain/narrative-consequence';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';

/** The consequences recorded in every campaign, each with its subject, target and scope. */
export abstract class NarrativeConsequenceRepository {
  abstract get(id: string): NarrativeConsequenceRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): NarrativeConsequenceRow[];
  abstract load(id: string): NarrativeConsequence | null;
  /** Stores a consequence just recorded. */
  abstract add(consequence: NarrativeConsequence): void;
  /** Stores the promotion and status of a stored consequence. */
  abstract save(consequence: NarrativeConsequence): void;
}
