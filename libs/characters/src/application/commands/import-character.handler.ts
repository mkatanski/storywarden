import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { NewCharacters, type NewCharacterResult } from '../characters/new-characters';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { commitCharacterEvents } from './commit-character-events';
import { ImportCharacterCommand } from './import-character.command';

/**
 * Imports the template as a new player character and, with a session, logs `character_imported`
 * and the character's first reconciliation, in one transaction; then publishes the events of the
 * character and its runtime state.
 */
@CommandHandler(ImportCharacterCommand)
export class ImportCharacterHandler implements ICommandHandler<ImportCharacterCommand> {
  constructor(
    private readonly newCharacters: NewCharacters,
    private readonly recorder: CharacterReconciliationRecorder,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ImportCharacterCommand): Promise<NewCharacterResult> {
    return promiseTry(() => this.import(command));
  }

  private import({ campaign, session, templateId }: ImportCharacterCommand): NewCharacterResult {
    const { characterId, reconciliation, character, collections, state } = this.transactions.run(
      () => {
        const written = this.newCharacters.fromTemplate(campaign, templateId);

        if (session) {
          this.eventLog.append(
            session.sessionId,
            'character_imported',
            { characterId: written.characterId, templateId },
            { visibility: 'public', turn: session.turn }
          );
          this.recorder.record(session, {
            characterId: written.characterId,
            reconciliation: written.reconciliation
          });
        }

        return written;
      }
    );

    commitCharacterEvents(this.publisher, character, state, collections);
    return { characterId, reconciliation };
  }
}
