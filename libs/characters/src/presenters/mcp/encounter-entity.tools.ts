import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import type { EntityInstantiationService } from '../../application/encounter-entities/entity-instantiation.service';
import type { EventLogRepository, EventMetadata } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';

const instantiatedEncounterEntitySchema = z.object({
  id: z.string().min(1),
  encounterId: z.string().min(1),
  blueprintRef: packScopedRefOutputSchema,
  displayName: z.string().min(1),
  summary: z.array(z.string()),
  sideKey: z.string().min(1).optional(),
  moduleState: z.record(z.string(), z.unknown()),
  status: z.enum(['active', 'removed']),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
});

const instantiateEncounterEntityInput = z.object({
  encounterId: nonEmptyStringInputSchema,
  blueprintRef: packScopedRefInputSchema,
  displayNameOverride: nonEmptyStringInputSchema.optional(),
  sideKey: nonEmptyStringInputSchema.optional()
});

const removeEncounterEntityInput = z.object({
  entityId: nonEmptyStringInputSchema,
  reasonCode: nonEmptyStringInputSchema
});

const removeEncounterEntityOutput = z.object({
  entityId: z.string().min(1),
  removedCombatantIds: z.array(z.string().min(1))
});

/**
 * What the encounter entity tools use: the session's event log and turn metadata, the transaction
 * runner, and the service that instantiates and removes encounter entities.
 */
export type EncounterEntityToolsDeps = {
  sessionId: string;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
  getEventMetadata: () => EventMetadata | undefined;
  /** Removal also removes the entity's combatants, through the actors' combatant removal port. */
  entityInstantiation: Pick<EntityInstantiationService, 'instantiate' | 'remove'>;
};

/** The tools that bring creature blueprints into an encounter and take them out again. */
export class EncounterEntityTools {
  constructor(private readonly deps: EncounterEntityToolsDeps) {}

  @Tool({
    name: 'instantiate_encounter_entity',
    description: 'Instantiate a creature blueprint into a light encounter entity.',
    input: instantiateEncounterEntityInput,
    output: instantiatedEncounterEntitySchema
  })
  instantiateEncounterEntity({
    encounterId,
    blueprintRef,
    displayNameOverride,
    sideKey
  }: z.output<typeof instantiateEncounterEntityInput>): Promise<
    z.output<typeof instantiatedEncounterEntitySchema>
  > {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const metadata = this.deps.getEventMetadata();
        const { entity } = this.deps.entityInstantiation.instantiate({
          encounterId,
          blueprintRef,
          ...(displayNameOverride ? { displayNameOverride } : {}),
          ...(sideKey ? { sideKey } : {})
        });

        this.deps.eventLog.append(
          this.deps.sessionId,
          'encounter_entity_instantiated',
          {
            entityId: entity.id,
            encounterId: entity.encounterId,
            blueprintRef: entity.blueprintRef,
            displayName: entity.displayName,
            summary: entity.summary,
            ...(entity.sideKey ? { sideKey: entity.sideKey } : {})
          },
          'public',
          metadata
        );

        return entity;
      })
    );
  }

  @Tool({
    name: 'remove_encounter_entity',
    description:
      'Remove an encounter entity and clean up combatant membership and live subject state.',
    input: removeEncounterEntityInput,
    output: removeEncounterEntityOutput
  })
  removeEncounterEntity({
    entityId,
    reasonCode
  }: z.output<typeof removeEncounterEntityInput>): Promise<
    z.output<typeof removeEncounterEntityOutput>
  > {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const metadata = this.deps.getEventMetadata();
        const result = this.deps.entityInstantiation.remove({ entityId, reasonCode });

        this.deps.eventLog.append(
          this.deps.sessionId,
          'encounter_entity_removed',
          { ...result, reasonCode },
          'public',
          metadata
        );

        return result;
      })
    );
  }
}
