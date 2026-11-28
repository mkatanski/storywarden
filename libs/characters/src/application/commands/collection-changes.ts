import { Injectable } from '@nestjs/common';
import { EventPublisher } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import type { OwnedCollection } from '../../domain/owned-collection';
import {
  type CharacterProjection,
  CharacterProjections
} from '../characters/character-projections';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { commitCharacterEvents } from './commit-character-events';

/** A change of a character's owned collection: its result, the saved collection and its owner. */
export type CollectionChange<T> = {
  result: T;
  collection: OwnedCollection;
  characterId: string;
};

/**
 * Runs a change of a character's owned collection for the owned item and power commands: the
 * change and its audit entry, then the refresh of the character's projection and its recorded
 * reconciliation, in one transaction; then publishes the events of the collection, the character
 * and its runtime state.
 */
@Injectable()
export class CollectionChanges {
  constructor(
    private readonly characterProjections: CharacterProjections,
    private readonly reconciliationRecorder: CharacterReconciliationRecorder,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  run<T>(session: SessionContext, change: () => CollectionChange<T>): T {
    const { result, collection, projection } = this.transactions.run(() => {
      const changed = change();

      return { ...changed, projection: this.refreshProjection(session, changed.characterId) };
    });

    this.publisher.mergeObjectContext(collection).commit();
    commitCharacterEvents(this.publisher, projection.character, projection.state);
    return result;
  }

  /**
   * Refreshes the character's projection after the change, records the reconciliation the refresh
   * made, and hands back the character and the state it saved.
   */
  private refreshProjection(session: SessionContext, characterId: string): CharacterProjection {
    const projection = this.characterProjections.refresh(session, {
      characterId,
      trigger: 'runtime_collection_mutated'
    });

    this.reconciliationRecorder.record(session, {
      characterId,
      reconciliation: projection.reconciliation
    });
    return projection;
  }
}
