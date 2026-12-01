import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { CampaignSheets, type ReloadCharacterResult } from '../characters/campaign-sheets';
import { CharacterScope } from '../characters/character-scope';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { commitCharacterEvents } from './commit-character-events';
import { ReloadCharacterCommand } from './reload-character.command';

/**
 * Reloads the sheet of a character in the campaign's scope and, with a session, logs
 * `character_reloaded` when the player asked for it, the owned collection's reconciliation when it
 * changed something and the state's reconciliation, in the turn in progress and in one
 * transaction; then publishes the events of the character, its collection and its runtime state.
 */
@CommandHandler(ReloadCharacterCommand)
export class ReloadCharacterHandler implements ICommandHandler<ReloadCharacterCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly sheets: CampaignSheets,
    private readonly recorder: CharacterReconciliationRecorder,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ReloadCharacterCommand): Promise<ReloadCharacterResult> {
    return promiseTry(() => this.reload(command));
  }

  private reload({
    campaign,
    session,
    characterId,
    requestedBy
  }: ReloadCharacterCommand): ReloadCharacterResult {
    this.scope.require(campaign, characterId);

    const { reconciliation, collectionReconciliation, character, collection, state } =
      this.transactions.run(() => {
        const reloaded = this.sheets.reload(campaign, characterId);

        if (session && requestedBy === 'player') {
          this.eventLog.append(
            session.sessionId,
            'character_reloaded',
            { characterId },
            { visibility: 'public', turn: session.turn }
          );
        }

        if (session) {
          this.recorder.recordCollection(session, {
            characterId,
            reconciliation: reloaded.collectionReconciliation
          });
          this.recorder.record(session, { characterId, reconciliation: reloaded.reconciliation });
        }

        return reloaded;
      });

    commitCharacterEvents(this.publisher, character, state, [collection]);
    return { reconciliation, collectionReconciliation };
  }
}
