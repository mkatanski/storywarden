import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import { InstantiateEncounterEntityCommand } from '../../application/commands/instantiate-encounter-entity.command';
import { RemoveEncounterEntityCommand } from '../../application/commands/remove-encounter-entity.command';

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
 * The tools that bring creature blueprints into an encounter and take them out again, each a
 * command that logs the change.
 */
@Injectable()
export class EncounterEntityTools {
  constructor(private readonly commandBus: CommandBus) {}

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
    return this.commandBus.execute(
      new InstantiateEncounterEntityCommand(session, {
        encounterId,
        blueprintRef,
        ...(displayNameOverride ? { displayNameOverride } : {}),
        ...(sideKey ? { sideKey } : {})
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
    return this.commandBus.execute(
      new RemoveEncounterEntityCommand(session, { entityId, reasonCode })
    );
  }
}
