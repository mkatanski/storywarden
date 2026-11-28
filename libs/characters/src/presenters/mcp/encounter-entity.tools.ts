import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { EntityInstantiationService } from '../../application/encounter-entities/entity-instantiation.service';
import type { SessionContext } from '@storywarden/shared/domain';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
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
 * The tools that bring creature blueprints into an encounter and take them out again, through the
 * entity instantiation service, and log each change.
 */
@Injectable()
export class EncounterEntityTools {
  constructor(
    /** Removal also removes the entity's combatants, through the combatant removal port. */
    private readonly entityInstantiation: EntityInstantiationService,
    private readonly eventLog: EventLogRepository,
    private readonly transaction: TransactionRunner
  ) {}

  @Tool({
    name: 'instantiate_encounter_entity',
    description: 'Instantiate a creature blueprint into a light encounter entity.',
    input: instantiateEncounterEntityInput,
    output: instantiatedEncounterEntitySchema
  })
  instantiateEncounterEntity(
    {
      encounterId,
      blueprintRef,
      displayNameOverride,
      sideKey
    }: z.output<typeof instantiateEncounterEntityInput>,
    session: SessionContext
  ): Promise<z.output<typeof instantiatedEncounterEntitySchema>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const { entity } = this.entityInstantiation.instantiate(session, {
          encounterId,
          blueprintRef,
          ...(displayNameOverride ? { displayNameOverride } : {}),
          ...(sideKey ? { sideKey } : {})
        });

        this.eventLog.append(
          session.sessionId,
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
          session.turn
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
  removeEncounterEntity(
    { entityId, reasonCode }: z.output<typeof removeEncounterEntityInput>,
    session: SessionContext
  ): Promise<z.output<typeof removeEncounterEntityOutput>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const result = this.entityInstantiation.remove({ entityId, reasonCode });

        this.eventLog.append(
          session.sessionId,
          'encounter_entity_removed',
          { ...result, reasonCode },
          'public',
          session.turn
        );

        return result;
      })
    );
  }
}
