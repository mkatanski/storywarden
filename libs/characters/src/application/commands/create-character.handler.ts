import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { NewCharacters, type NewCharacterResult } from '../characters/new-characters';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { commitCharacterEvents } from './commit-character-events';
import { CreateCharacterCommand } from './create-character.command';

/**
 * Writes the character the completed draft describes and, with a session, logs
 * `character_created` and the character's first reconciliation, in one transaction; then
 * publishes the events of the character and its runtime state.
 */
@CommandHandler(CreateCharacterCommand)
export class CreateCharacterHandler implements ICommandHandler<CreateCharacterCommand> {
  constructor(
    private readonly newCharacters: NewCharacters,
    private readonly recorder: CharacterReconciliationRecorder,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: CreateCharacterCommand): Promise<NewCharacterResult> {
    return promiseTry(() => this.create(command));
  }

  private create({ campaign, session, draft }: CreateCharacterCommand): NewCharacterResult {
    const { characterId, reconciliation, character, collections, state } = this.transactions.run(
      () => {
        const written = this.newCharacters.fromDraft(campaign, draft);

        if (session) {
          this.eventLog.append(
            session.sessionId,
            'character_created',
            { characterId: written.characterId, draftId: draft.draftId },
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
