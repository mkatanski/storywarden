import type { CampaignContext } from '@storywarden/shared/domain';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import type { NarrativeStateRecords } from './state-records';
import type {
  NarrativeStateRow,
  NarrativeStateServiceDeps,
  NarrativeStateType,
  NarrativeTerminalStatus
} from './types';

export type PromoteNarrativeStateInput = {
  stateType: NarrativeStateType;
  stateId: string;
  promotion: NarrativePromotion;
};

export type ResolveNarrativeStateInput = {
  stateType: NarrativeStateType;
  stateId: string;
  terminalStatus: NarrativeTerminalStatus;
  reasonCode: string;
  replacementStateId?: string;
};

/** A state's move into a terminal status, as `resolveNarrativeState` reports it. */
export type NarrativeStateResolution = {
  stateType: NarrativeStateType;
  stateId: string;
  fromStatus: NarrativeStateRow['status'];
  toStatus: NarrativeTerminalStatus;
  reasonCode: string;
  row: NarrativeStateRow;
  replacementStateId?: string;
};

export type NarrativeLifecycleDeps = Pick<
  NarrativeStateServiceDeps,
  'relationships' | 'consequences' | 'threads'
> & {
  records: NarrativeStateRecords;
};

function assertTerminalStatusAllowed(
  stateType: NarrativeStateType,
  terminalStatus: NarrativeTerminalStatus
) {
  const allowed = {
    relationship: ['retired', 'superseded'],
    consequence: ['resolved', 'superseded', 'retired'],
    thread: ['resolved', 'closed', 'superseded']
  } as const;

  if (!allowed[stateType].includes(terminalStatus as never)) {
    throw new Error(`Invalid terminal transition for ${stateType}`);
  }
}

function assertReasonCode(reasonCode: string) {
  if (reasonCode.trim().length === 0) {
    throw new Error('resolveNarrativeState requires a non-empty reasonCode');
  }
}

/** Promotes each campaign's state rows and moves them into terminal statuses. */
export class NarrativeLifecycle {
  constructor(private readonly deps: NarrativeLifecycleDeps) {}

  promote(
    campaign: CampaignContext,
    promotionInput: PromoteNarrativeStateInput
  ): NarrativeStateRow {
    this.deps.records.get(campaign, promotionInput.stateType, promotionInput.stateId);

    const updated = this.updatePromotion(
      promotionInput.stateType,
      promotionInput.stateId,
      promotionInput.promotion
    );

    if (!updated) {
      throw new Error(`Narrative ${promotionInput.stateType} not found: ${promotionInput.stateId}`);
    }

    return updated;
  }

  /** Moves a state into a terminal status allowed for its type and reports the transition. */
  resolve(
    campaign: CampaignContext,
    resolveInput: ResolveNarrativeStateInput
  ): NarrativeStateResolution {
    assertReasonCode(resolveInput.reasonCode);
    assertTerminalStatusAllowed(resolveInput.stateType, resolveInput.terminalStatus);

    const row = this.deps.records.get(campaign, resolveInput.stateType, resolveInput.stateId);
    const fromStatus = row.status;

    if (
      resolveInput.replacementStateId &&
      !this.deps.records.findAny(campaign, resolveInput.replacementStateId)
    ) {
      throw new Error(`Replacement narrative state not found: ${resolveInput.replacementStateId}`);
    }

    if (resolveInput.stateType === 'relationship') {
      this.deps.relationships.updateStatus(
        resolveInput.stateId,
        resolveInput.terminalStatus as 'retired' | 'superseded'
      );
    } else if (resolveInput.stateType === 'consequence') {
      this.deps.consequences.updateStatus(
        resolveInput.stateId,
        resolveInput.terminalStatus as 'resolved' | 'superseded' | 'retired'
      );
    } else {
      this.deps.threads.updateStatus(
        resolveInput.stateId,
        resolveInput.terminalStatus as 'resolved' | 'closed' | 'superseded'
      );
    }

    const updatedRow = this.deps.records.get(
      campaign,
      resolveInput.stateType,
      resolveInput.stateId
    );

    return {
      stateType: resolveInput.stateType,
      stateId: resolveInput.stateId,
      fromStatus,
      toStatus: resolveInput.terminalStatus,
      reasonCode: resolveInput.reasonCode,
      row: updatedRow,
      ...(resolveInput.replacementStateId
        ? { replacementStateId: resolveInput.replacementStateId }
        : {})
    };
  }

  private updatePromotion(
    stateType: NarrativeStateType,
    stateId: string,
    promotion: NarrativePromotion
  ): NarrativeStateRow | null {
    if (stateType === 'relationship') {
      this.deps.relationships.updatePromotion(stateId, promotion);
      return this.deps.relationships.get(stateId);
    }

    if (stateType === 'consequence') {
      this.deps.consequences.updatePromotion(stateId, promotion);
      return this.deps.consequences.get(stateId);
    }

    this.deps.threads.updatePromotion(stateId, promotion);
    return this.deps.threads.get(stateId);
  }
}
