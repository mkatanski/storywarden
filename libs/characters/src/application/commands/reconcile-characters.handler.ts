import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { Character } from '../../domain/character';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { compileStaleDerivedState } from '../advancement/runtime-repair';
import { CharacterScope } from '../characters/character-scope';
import { DerivedStateCompiler } from '../characters/derived-state-compiler';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterRulesLookups } from '../ports/character-rules-lookups.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from '../state/character-state-projection.service';
import { commitCharacterEvents } from './commit-character-events';
import { ReconcileCharactersCommand } from './reconcile-characters.command';

function reconciliationChanged(reconciliation: CharacterStateReconciliation): boolean {
  return (
    reconciliation.initializedResources.length > 0 ||
    reconciliation.clampedResources.length > 0 ||
    reconciliation.maxValueChangedResources.length > 0 ||
    reconciliation.visibilityChangedResources.length > 0
  );
}

/**
 * For each character in the session's campaign, in order: rebuilds its derived state when it is
 * stale (the character's derived cache, then the compiled state), reconciles its runtime state,
 * and logs the reconciliation when it changed something, all in one transaction; then publishes
 * the events of each character and its state.
 */
@CommandHandler(ReconcileCharactersCommand)
export class ReconcileCharactersHandler implements ICommandHandler<ReconcileCharactersCommand> {
  // Nest injects each collaborator by type, so they come one by one.
  constructor(
    private readonly scope: CharacterScope,
    private readonly characters: CharacterRepository,
    private readonly systems: CharactersSystemSource,
    private readonly advancementDerivedStateService: AdvancementDerivedStateService,
    private readonly rulesLookups: CharacterRulesLookups,
    private readonly derivedState: DerivedStateCompiler,
    private readonly projectionService: CharacterStateProjectionService,
    private readonly recorder: CharacterReconciliationRecorder,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ReconcileCharactersCommand): Promise<void> {
    return promiseTry(() => {
      this.reconcile(command);
    });
  }

  private reconcile({ session }: ReconcileCharactersCommand): void {
    const { mappings } = this.systems.get(session.system).character;
    const reconciled = this.transactions.run(() =>
      this.scope
        .list(session)
        .map((stored): { character: Character; state: RuntimeSubjectState } => {
          const character = Character.restore(stored);
          const rebuild = compileStaleDerivedState({
            campaign: session,
            character: stored,
            advancementDerivedStateService: this.advancementDerivedStateService,
            rulesLookups: this.rulesLookups,
            runtimeCollections: this.derivedState.buildRuntimeCollectionsView(
              session,
              character.id
            ),
            mappings
          });

          if (rebuild) {
            character.refreshDerivedCache(rebuild.derivedCache);
            this.characters.upsert(character.toRecord());
            this.advancementDerivedStateService.upsert({
              characterId: character.id,
              compiled: rebuild.compiled
            });
          }

          const { reconciliation, state } = this.projectionService.project(session, {
            character: character.toRecord(),
            trigger: 'startup'
          });

          if (reconciliationChanged(reconciliation)) {
            this.recorder.record(session, { characterId: character.id, reconciliation });
          }

          return { character, state };
        })
    );

    for (const { character, state } of reconciled) {
      commitCharacterEvents(this.publisher, character, state);
    }
  }
}
