import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import type { CharacterScope } from '../../application/characters/character-scope';
import type { OwnedRuntimeCollectionsService } from '../../application/owned-collections/owned-runtime-collections.service';
import type { EventLogRepository, EventMetadata } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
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
import { assertScopedCollectionOwner } from './runtime-subjects';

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
 * What the power tools use: the character scope an owner must be in, the session's event log and
 * turn metadata, the owned runtime collections, and the character projection refresh that runs
 * after each mutation.
 */
export type PowerToolsDeps = CharacterProjectionRefresh & {
  characterScope: Pick<CharacterScope, 'require'>;
  sessionId: string;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
  getEventMetadata: () => EventMetadata | undefined;
  ownedRuntimeCollections: Pick<
    OwnedRuntimeCollectionsService,
    'listPowerState' | 'preparePower' | 'unpreparePower'
  >;
};

/** The tools for the granted and prepared powers of a character in the campaign. */
export class PowerTools {
  constructor(private readonly deps: PowerToolsDeps) {}

  @Tool({
    name: 'list_power_state',
    description: 'List granted and prepared power state for one runtime subject.',
    input: listPowerStateInput,
    output: listPowerStateOutput
  })
  listPowerState({
    owner
  }: z.output<typeof listPowerStateInput>): Promise<z.output<typeof listPowerStateOutput>> {
    return promiseTry(() =>
      this.deps.ownedRuntimeCollections.listPowerState(
        assertScopedCollectionOwner(this.deps.characterScope, owner)
      )
    );
  }

  @Tool({
    name: 'prepare_power',
    description: 'Persist prepared runtime power state for one runtime subject.',
    input: powerInputSchema,
    output: preparedPowerStateSchema
  })
  preparePower({
    owner,
    powerRef
  }: z.output<typeof powerInputSchema>): Promise<z.output<typeof preparedPowerStateSchema>> {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const metadata = this.deps.getEventMetadata();
        const prepared = this.deps.ownedRuntimeCollections.preparePower({
          owner: assertScopedCollectionOwner(this.deps.characterScope, owner),
          powerRef
        });

        this.deps.eventLog.append(
          this.deps.sessionId,
          'power_prepared',
          {
            owner: prepared.owner,
            powerRef: prepared.powerRef
          },
          'public',
          metadata
        );
        refreshCharacterProjection(this.deps, prepared.owner.id, 'power_prepared');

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
  unpreparePower({
    owner,
    powerRef
  }: z.output<typeof powerInputSchema>): Promise<z.output<typeof unpreparePowerOutput>> {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const metadata = this.deps.getEventMetadata();
        const scopedOwner = assertScopedCollectionOwner(this.deps.characterScope, owner);

        this.deps.ownedRuntimeCollections.unpreparePower({ owner: scopedOwner, powerRef });
        this.deps.eventLog.append(
          this.deps.sessionId,
          'power_unprepared',
          {
            owner: scopedOwner,
            powerRef
          },
          'public',
          metadata
        );
        refreshCharacterProjection(this.deps, scopedOwner.id, 'power_unprepared');

        return { ok: true as const };
      })
    );
  }
}
