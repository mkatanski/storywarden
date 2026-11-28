import type { CampaignContext } from '@storywarden/shared/domain';
import type {
  NarrativeStateRow,
  NarrativeStateServiceDeps,
  NarrativeStateSnapshot,
  NarrativeStateType
} from './types';

/** The relationship, consequence and thread repositories. */
export type NarrativeStateRecordsDeps = Pick<
  NarrativeStateServiceDeps,
  'relationships' | 'consequences' | 'threads'
>;

/** Reads a campaign's state rows, never another campaign's. */
export class NarrativeStateRecords {
  constructor(private readonly deps: NarrativeStateRecordsDeps) {}

  /** Loads a state row of the given type, or throws if the campaign has none with that id. */
  get(
    campaign: CampaignContext,
    stateType: NarrativeStateType,
    stateId: string
  ): NarrativeStateRow {
    const { campaignId } = campaign;

    if (stateType === 'relationship') {
      const row = this.deps.relationships.get(stateId);

      if (!row || row.campaignId !== campaignId) {
        throw new Error(`Narrative relationship not found: ${stateId}`);
      }

      return row;
    }

    if (stateType === 'consequence') {
      const row = this.deps.consequences.get(stateId);

      if (!row || row.campaignId !== campaignId) {
        throw new Error(`Narrative consequence not found: ${stateId}`);
      }

      return row;
    }

    const row = this.deps.threads.get(stateId);

    if (!row || row.campaignId !== campaignId) {
      throw new Error(`Narrative thread not found: ${stateId}`);
    }

    return row;
  }

  /** Finds a state row of any type in the campaign. */
  findAny(campaign: CampaignContext, stateId: string): NarrativeStateRow | null {
    const { campaignId } = campaign;
    const relationship = this.deps.relationships.get(stateId);

    if (relationship?.campaignId === campaignId) {
      return relationship;
    }

    const consequence = this.deps.consequences.get(stateId);

    if (consequence?.campaignId === campaignId) {
      return consequence;
    }

    const thread = this.deps.threads.get(stateId);

    if (thread?.campaignId === campaignId) {
      return thread;
    }

    return null;
  }

  list(campaign: CampaignContext): NarrativeStateSnapshot {
    const { campaignId } = campaign;

    return {
      relationships: this.deps.relationships.listByCampaign(campaignId),
      consequences: this.deps.consequences.listByCampaign(campaignId),
      threads: this.deps.threads.listByCampaign(campaignId)
    };
  }
}
