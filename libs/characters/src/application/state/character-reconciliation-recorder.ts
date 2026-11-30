import { Injectable } from '@nestjs/common';
import {
  mostRestrictiveVisibility,
  type SessionContext,
  type Visibility
} from '@storywarden/shared/domain';
import { EventLogRepository } from '@storywarden/audit';
import type { DerivedStateCompileError } from '../../domain/derived-state-compile.error';
import type { CharacterStateReconciliation } from './character-state-projection.service';
import { RuntimeSubjectResourceRepository } from '../ports/runtime-subject-resource.repository';

/** Input of `CharacterReconciliationRecorder.record`. */
export type RecordCharacterReconciliationInput = {
  characterId: string;
  reconciliation: CharacterStateReconciliation;
};

function reconciliationResourceIds(reconciliation: CharacterStateReconciliation) {
  return [
    ...reconciliation.initializedResources,
    ...reconciliation.clampedResources.map((resource) => resource.resourceId),
    ...reconciliation.maxValueChangedResources.map((resource) => resource.resourceId),
    ...reconciliation.visibilityChangedResources.map((resource) => resource.resourceId)
  ];
}

function reconciliationVisibilities(
  reconciliation: CharacterStateReconciliation,
  lookupResourceVisibility: (resourceId: string) => Visibility | null
) {
  return [
    ...reconciliationResourceIds(reconciliation).flatMap((resourceId) => {
      const visibility = lookupResourceVisibility(resourceId);
      return visibility ? [visibility] : [];
    }),
    ...reconciliation.visibilityChangedResources.flatMap((resource) => [
      resource.fromVisibility,
      resource.toVisibility
    ])
  ];
}

/**
 * Records what reconciling a character did in the session's event log. A state reconciliation is
 * `character_state_reconciled`, with the session's turn. The event takes the most restrictive
 * visibility of the resources the reconciliation touched, including the visibility a resource
 * changed from, so it never reveals more than the state it describes. A derived state the session
 * startup could not compile again is `derived_state_compile_failed`.
 */
@Injectable()
export class CharacterReconciliationRecorder {
  constructor(
    private readonly eventLog: EventLogRepository,
    private readonly resources: RuntimeSubjectResourceRepository
  ) {}

  record(
    session: SessionContext,
    { characterId, reconciliation }: RecordCharacterReconciliationInput
  ): void {
    const visibility = mostRestrictiveVisibility(
      reconciliationVisibilities(reconciliation, (resourceId) => {
        const row = this.resources.get({ kind: 'character', id: characterId }, resourceId);
        return row?.visibility ?? null;
      })
    );

    this.eventLog.append(
      session.sessionId,
      'character_state_reconciled',
      {
        characterId,
        ...reconciliation
      },
      { visibility, turn: session.turn }
    );
  }

  /**
   * Records that the session startup could not compile a character's stale derived state again
   * and kept its stored derived state and runtime state, without reconciling them: the character,
   * the provider and its error, for the owner audit and in no turn, since the startup runs before
   * any.
   */
  recordCompileFailure(session: SessionContext, error: DerivedStateCompileError): void {
    this.eventLog.append(
      session.sessionId,
      'derived_state_compile_failed',
      { ...error.failure, error: error.reason, kept: ['derived_state', 'runtime_state'] },
      { visibility: 'owner_audit', turn: undefined }
    );
  }
}
