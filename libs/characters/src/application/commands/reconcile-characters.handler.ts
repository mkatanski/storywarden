import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { Character } from '../../domain/character';
import type { StoredRuntimeCharacter } from '../../domain/character.types';
import { DerivedStateCompileError } from '../../domain/derived-state-compile.error';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { compileStaleDerivedState, type DerivedStateRebuild } from '../advancement/runtime-repair';
import { CharacterScope } from '../characters/character-scope';
import { DerivedStateCompiler } from '../characters/derived-state-compiler';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterRulesLookups } from '../ports/character-rules-lookups.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from '../state/character-state-projection.service';
import { commitCharacterEvents } from './commit-character-events';
import { ReconcileCharactersCommand } from './reconcile-characters.command';

/**
 * A character's derived state at startup: current, compiled again because it was stale, or kept
 * as stored, with its runtime state, because its provider could not compile it.
 */
type StartupDerivedState =
  { kind: 'current' } | { kind: 'rebuilt'; rebuild: DerivedStateRebuild } | { kind: 'kept' };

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
 * the events of each character and its state. A character whose rebuild fails keeps its stored
 * derived state and runtime state, unreconciled, and the failure is logged
 * (`derived_state_compile_failed`), so one bad sheet neither stops the session from opening nor
 * undoes the others' rebuilds.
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
        .flatMap((stored): Array<{ character: Character; state: RuntimeSubjectState }> => {
          const derived = this.rebuildOrKeep(session, stored, mappings);

          // A character the provider cannot compile keeps its stored derived and runtime state:
          // its old cache may not match what the module's resources read now.
          if (derived.kind === 'kept') {
            return [];
          }

          const character = Character.restore(stored);

          if (derived.kind === 'rebuilt') {
            character.refreshDerivedCache(derived.rebuild.derivedCache);
            this.characters.upsert(character.toRecord());
            this.advancementDerivedStateService.upsert({
              characterId: character.id,
              compiled: derived.rebuild.compiled
            });
          }

          const { reconciliation, state } = this.projectionService.project(session, {
            character: character.toRecord(),
            trigger: 'startup'
          });

          if (reconciliationChanged(reconciliation)) {
            this.recorder.record(session, { characterId: character.id, reconciliation });
          }

          return [{ character, state }];
        })
    );

    for (const { character, state } of reconciled) {
      commitCharacterEvents(this.publisher, character, state);
    }
  }

  /**
   * The character's derived state at startup: current, compiled again because it was stale, or
   * kept as stored because the compile failed. A failure is logged for the owner and does not stop
   * the session from opening or the other characters from being compiled; a call that compiles the
   * character on purpose, such as a sheet reload, still fails with it.
   */
  private rebuildOrKeep(
    session: SessionContext,
    stored: StoredRuntimeCharacter,
    mappings: { displayName: string; summary: string[] }
  ): StartupDerivedState {
    try {
      const rebuild = compileStaleDerivedState({
        campaign: session,
        character: stored,
        advancementDerivedStateService: this.advancementDerivedStateService,
        rulesLookups: this.rulesLookups,
        runtimeCollections: this.derivedState.buildRuntimeCollectionsView(session, stored.id),
        mappings
      });

      return rebuild ? { kind: 'rebuilt', rebuild } : { kind: 'current' };
    } catch (error) {
      if (!(error instanceof DerivedStateCompileError)) {
        throw error;
      }

      this.recorder.recordCompileFailure(session, error);
      return { kind: 'kept' };
    }
  }
}
