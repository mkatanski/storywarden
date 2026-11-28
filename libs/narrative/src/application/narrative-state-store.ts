import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { NarrativeConsequence } from '../domain/narrative-consequence';
import { NarrativeStateNotFoundError } from '../domain/narrative-state-not-found.error';
import type {
  NarrativeStateRow,
  NarrativeStateSnapshot,
  NarrativeStateType
} from '../domain/narrative-state.types';
import type { NarrativeThread } from '../domain/narrative-thread';
import type { RelationshipState } from '../domain/relationship-state';
import { NarrativeConsequenceRepository } from './ports/narrative-consequence.repository';
import { NarrativeThreadRepository } from './ports/narrative-thread.repository';
import { RelationshipStateRepository } from './ports/relationship-state.repository';

/** A relationship, consequence or thread, as the commands that promote and resolve load it. */
export type AnyNarrativeState = RelationshipState | NarrativeConsequence | NarrativeThread;

/**
 * The relationships, consequences and threads of each campaign, whatever their type, over their
 * three repositories. Every lookup is scoped to the campaign: a state of another campaign is not
 * found.
 */
@Injectable()
export class NarrativeStateStore {
  constructor(
    private readonly relationships: RelationshipStateRepository,
    private readonly consequences: NarrativeConsequenceRepository,
    private readonly threads: NarrativeThreadRepository
  ) {}

  /** Loads the state of the given type, or throws if the campaign has none with that id. */
  load(
    campaign: CampaignContext,
    stateType: NarrativeStateType,
    stateId: string
  ): AnyNarrativeState {
    const state = this.repositoryOf(stateType).load(stateId);

    if (state?.campaignId !== campaign.campaignId) {
      throw NarrativeStateNotFoundError.of(stateType, stateId);
    }

    return state;
  }

  save(state: AnyNarrativeState): void {
    switch (state.stateType) {
      case 'relationship':
        this.relationships.save(state);
        return;
      case 'consequence':
        this.consequences.save(state);
        return;
      case 'thread':
        this.threads.save(state);
        return;
    }
  }

  /** Reads the stored row of the given type, or throws if the campaign has none with that id. */
  row(
    campaign: CampaignContext,
    stateType: NarrativeStateType,
    stateId: string
  ): NarrativeStateRow {
    const row = this.repositoryOf(stateType).get(stateId);

    if (row?.campaignId !== campaign.campaignId) {
      throw NarrativeStateNotFoundError.of(stateType, stateId);
    }

    return row;
  }

  /** Finds the stored row of a state of any type in the campaign. */
  findAny(campaign: CampaignContext, stateId: string): NarrativeStateRow | null {
    for (const stateType of ['relationship', 'consequence', 'thread'] as const) {
      const row = this.repositoryOf(stateType).get(stateId);

      if (row?.campaignId === campaign.campaignId) {
        return row;
      }
    }

    return null;
  }

  list(campaign: CampaignContext): NarrativeStateSnapshot {
    const { campaignId } = campaign;

    return {
      relationships: this.relationships.listByCampaign(campaignId),
      consequences: this.consequences.listByCampaign(campaignId),
      threads: this.threads.listByCampaign(campaignId)
    };
  }

  private repositoryOf(stateType: NarrativeStateType): {
    load(stateId: string): AnyNarrativeState | null;
    get(stateId: string): NarrativeStateRow | null;
  } {
    switch (stateType) {
      case 'relationship':
        return this.relationships;
      case 'consequence':
        return this.consequences;
      case 'thread':
        return this.threads;
    }
  }
}
