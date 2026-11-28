import { Injectable } from '@nestjs/common';
import { EventPublisher } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import type { OwnedCollection } from '../../domain/owned-collection';
import { CharacterProjections } from '../characters/character-projections';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { commitCharacterEvents } from './commit-character-events';
import { refreshCharacterProjection } from './refresh-character-projection';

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
    const { characterProjections, reconciliationRecorder } = this;
    const { result, collection, projection } = this.transactions.run(() => {
      const changed = change();

      return {
        ...changed,
        projection: refreshCharacterProjection(
          { characterProjections, reconciliationRecorder },
          session,
          changed.characterId
        )
      };
    });

    this.publisher.mergeObjectContext(collection).commit();
    commitCharacterEvents(this.publisher, projection.character, projection.state);
    return result;
  }
}
