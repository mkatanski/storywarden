import type { EntityBlueprintRef } from '../encounter-entity.types';

/**
 * The blueprint `blueprintRef` was brought into encounter `encounterId` as the active entity
 * `entityId`, named `displayName`, on side `sideKey` when it has one.
 */
export class EncounterEntityInstantiatedEvent {
  constructor(
    readonly entityId: string,
    readonly encounterId: string,
    readonly blueprintRef: EntityBlueprintRef,
    readonly displayName: string,
    readonly summary: string[],
    readonly sideKey: string | undefined,
    readonly moduleState: Record<string, unknown>
  ) {}
}
