import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { CharacterScope } from '../../application/characters/character-scope';
import { CharacterProjections } from '../../application/characters/character-projections';
import { OwnedRuntimeCollectionsService } from '../../application/owned-collections/owned-runtime-collections.service';
import { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import {
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import {
  refreshCharacterProjection,
  type CharacterProjectionRefresh
} from './character-projection';
import { assertScopedCollectionOwner } from '../../application/runtime-subjects';

const grantedPowerStateSchema = z.object({
  owner: runtimeSubjectRefOutputSchema,
  powerRef: packScopedRefOutputSchema,
  source: z.string().min(1)
});

const preparedPowerStateSchema = z.object({
  owner: runtimeSubjectRefOutputSchema,
  powerRef: packScopedRefOutputSchema,
  preparedAt: z.string().min(1)
});

const powerInputSchema = z.object({
  owner: runtimeSubjectRefInputSchema,
  powerRef: packScopedRefInputSchema
});

const listPowerStateInput = z.object({
  owner: runtimeSubjectRefInputSchema
});

const listPowerStateOutput = z.object({
  granted: z.array(grantedPowerStateSchema),
  prepared: z.array(preparedPowerStateSchema)
});

const unpreparePowerOutput = z.object({
  ok: z.literal(true)
});

/**
 * The tools for the granted and prepared powers of a character in the campaign, whose owner must
 * be in the campaign's character scope. Each mutation is logged and refreshes the character's
 * projection.
 */
@Injectable()
export class PowerTools {
  /** Refreshes a character's projection after each mutation, and records the reconciliation. */
  private readonly projection: CharacterProjectionRefresh;

  constructor(
    private readonly characterScope: CharacterScope,
    private readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService,
    characterProjections: CharacterProjections,
    reconciliationRecorder: CharacterReconciliationRecorder,
    private readonly eventLog: EventLogRepository,
    private readonly transaction: TransactionRunner
  ) {
    this.projection = { characterProjections, reconciliationRecorder };
  }

  @Tool({
    name: 'list_power_state',
    description: 'List granted and prepared power state for one runtime subject.',
    input: listPowerStateInput,
    output: listPowerStateOutput
  })
  listPowerState(
    { owner }: z.output<typeof listPowerStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof listPowerStateOutput>> {
    return promiseTry(() => {
      return this.ownedRuntimeCollections.listPowerState(
        session,
        assertScopedCollectionOwner(this.characterScope, session, owner)
      );
    });
  }

  @Tool({
    name: 'prepare_power',
    description: 'Persist prepared runtime power state for one runtime subject.',
    input: powerInputSchema,
    output: preparedPowerStateSchema
  })
  preparePower(
    { owner, powerRef }: z.output<typeof powerInputSchema>,
    session: SessionContext
  ): Promise<z.output<typeof preparedPowerStateSchema>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const prepared = this.ownedRuntimeCollections.preparePower(session, {
          owner: assertScopedCollectionOwner(this.characterScope, session, owner),
          powerRef
        });

        this.eventLog.append(
          session.sessionId,
          'power_prepared',
          {
            owner: prepared.owner,
            powerRef: prepared.powerRef
          },
          'public',
          session.turn
        );
        refreshCharacterProjection(this.projection, session, prepared.owner.id);

        return prepared;
      })
    );
  }

  @Tool({
    name: 'unprepare_power',
    description: 'Remove prepared runtime power state for one runtime subject.',
    input: powerInputSchema,
    output: unpreparePowerOutput
  })
  unpreparePower(
    { owner, powerRef }: z.output<typeof powerInputSchema>,
    session: SessionContext
  ): Promise<z.output<typeof unpreparePowerOutput>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const scopedOwner = assertScopedCollectionOwner(this.characterScope, session, owner);

        this.ownedRuntimeCollections.unpreparePower({ owner: scopedOwner, powerRef });
        this.eventLog.append(
          session.sessionId,
          'power_unprepared',
          {
            owner: scopedOwner,
            powerRef
          },
          'public',
          session.turn
        );
        refreshCharacterProjection(this.projection, session, scopedOwner.id);

        return { ok: true as const };
      })
    );
  }
}
