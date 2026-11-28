import { mostRestrictiveVisibility, type Visibility } from '@storywarden/shared/domain';
import type { EventLogRepository, EventMetadata } from '@storywarden/audit';
import type { CharacterStateReconciliation } from './character-state-projection.service';
import type { RuntimeSubjectResourceRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-resource.repository';

/** What the recorder needs: the session it records into, and where it reads visibility. */
export type CharacterReconciliationRecorderDeps = {
  sessionId: string;
  /** Read on every append, so the event carries the turn metadata current at that moment. */
  getEventMetadata: () => EventMetadata | undefined;
  eventLog: Pick<EventLogRepository, 'append'>;
  resources: Pick<RuntimeSubjectResourceRepository, 'get'>;
};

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
 * Records a character's state reconciliation in the session's event log as
 * `character_state_reconciled`. The event takes the most restrictive visibility of the resources
 * the reconciliation touched, including the visibility a resource changed from, so it never
 * reveals more than the state it describes.
 */
export class CharacterReconciliationRecorder {
  constructor(private readonly deps: CharacterReconciliationRecorderDeps) {}

  record({ characterId, reconciliation }: RecordCharacterReconciliationInput): void {
    const visibility = mostRestrictiveVisibility(
      reconciliationVisibilities(reconciliation, (resourceId) => {
        const row = this.deps.resources.get({ kind: 'character', id: characterId }, resourceId);
        return row?.visibility ?? null;
      })
    );

    this.deps.eventLog.append(
      this.deps.sessionId,
      'character_state_reconciled',
      {
        characterId,
        ...reconciliation
      },
      visibility,
      this.deps.getEventMetadata()
    );
  }
}
