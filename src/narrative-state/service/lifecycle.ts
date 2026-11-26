import type { NarrativePromotion } from '../../db/repositories/relationship-state-repository.js';
import { getAnyStateRecord, getStateRecord, type StateRecordDeps } from './state-records.js';
import type { NarrativeStateType, NarrativeTerminalStatus } from './types.js';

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

function updatePromotion(
  deps: StateRecordDeps,
  stateType: NarrativeStateType,
  stateId: string,
  promotion: NarrativePromotion
) {
  if (stateType === 'relationship') {
    deps.relationships.updatePromotion(stateId, promotion);
    return deps.relationships.get(stateId);
  }

  if (stateType === 'consequence') {
    deps.consequences.updatePromotion(stateId, promotion);
    return deps.consequences.get(stateId);
  }

  deps.threads.updatePromotion(stateId, promotion);
  return deps.threads.get(stateId);
}

export function promoteNarrativeState(
  deps: StateRecordDeps,
  promotionInput: PromoteNarrativeStateInput
) {
  getStateRecord(deps, promotionInput.stateType, promotionInput.stateId);

  const updated = updatePromotion(
    deps,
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
export function resolveNarrativeState(
  deps: StateRecordDeps,
  resolveInput: ResolveNarrativeStateInput
) {
  assertReasonCode(resolveInput.reasonCode);
  assertTerminalStatusAllowed(resolveInput.stateType, resolveInput.terminalStatus);

  const row = getStateRecord(deps, resolveInput.stateType, resolveInput.stateId);
  const fromStatus = row.status;

  if (
    resolveInput.replacementStateId &&
    !getAnyStateRecord(deps, resolveInput.replacementStateId)
  ) {
    throw new Error(`Replacement narrative state not found: ${resolveInput.replacementStateId}`);
  }

  if (resolveInput.stateType === 'relationship') {
    deps.relationships.updateStatus(
      resolveInput.stateId,
      resolveInput.terminalStatus as 'retired' | 'superseded'
    );
  } else if (resolveInput.stateType === 'consequence') {
    deps.consequences.updateStatus(
      resolveInput.stateId,
      resolveInput.terminalStatus as 'resolved' | 'superseded' | 'retired'
    );
  } else {
    deps.threads.updateStatus(
      resolveInput.stateId,
      resolveInput.terminalStatus as 'resolved' | 'closed' | 'superseded'
    );
  }

  const updatedRow = getStateRecord(deps, resolveInput.stateType, resolveInput.stateId);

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
