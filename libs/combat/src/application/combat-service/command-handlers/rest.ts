import { randomUUID } from 'node:crypto';
import type { CombatDefinitionsDocument, CombatMutationResult } from '../../../domain/combat.types';
import type { CombatCommandByKind, CombatCommandHandlers } from '../command-dispatch';
import type { ProgressionCommitter } from '../commit';
import { parseActiveRestMetadata } from '../../../domain/progression-record.types';
import { getActiveRestState, getKnownRestKind } from '../guards';
import { uniqueCharacterSubjects } from '../rest-subjects';
import type { CombatStateReader } from '../types';

export type RestCommandsDeps = {
  sessionId: string;
  combatState: CombatStateReader;
  combatDefinitions: CombatDefinitionsDocument;
  committer: ProgressionCommitter;
};

/** The session's rest commands: start, complete and interrupt a rest. */
export class RestCommands {
  constructor(private readonly deps: RestCommandsDeps) {}

  handlers(): Pick<CombatCommandHandlers, 'start_rest' | 'complete_rest' | 'interrupt_rest'> {
    return {
      start_rest: (command) => this.startRest(command),
      complete_rest: (command) => this.completeRest(command),
      interrupt_rest: (command) => this.interruptRest(command)
    };
  }

  private startRest(command: CombatCommandByKind['start_rest']): CombatMutationResult {
    getKnownRestKind(this.deps.combatDefinitions, command.restKindId);
    return this.deps.committer.commit([
      {
        scopeType: 'session',
        scopeId: this.deps.sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: command.restStateId ?? randomUUID(),
          restKindId: command.restKindId,
          subjects: command.subjects
        }
      }
    ]);
  }

  private completeRest(command: CombatCommandByKind['complete_rest']): CombatMutationResult {
    const activeRest = getActiveRestState(
      this.deps.combatState,
      this.deps.sessionId,
      command.restStateId
    );
    const restKind = getKnownRestKind(this.deps.combatDefinitions, activeRest.restKindId);
    const activeRestMetadata = parseActiveRestMetadata(
      activeRest.restStateId,
      activeRest.metadataJson
    );

    return this.deps.committer.commit([
      {
        scopeType: 'session',
        scopeId: this.deps.sessionId,
        kind: 'rest_completed',
        payload: {
          restStateId: command.restStateId,
          restKindId: activeRest.restKindId,
          elapsedUnit: command.elapsed.unit,
          elapsedAmount: command.elapsed.amount,
          interrupted: command.interrupted,
          subjects: uniqueCharacterSubjects(activeRestMetadata.subjects),
          completionRecoveries: restKind.completionRecoveries
        }
      }
    ]);
  }

  private interruptRest(command: CombatCommandByKind['interrupt_rest']): CombatMutationResult {
    const activeRest = getActiveRestState(
      this.deps.combatState,
      this.deps.sessionId,
      command.restStateId
    );

    return this.deps.committer.commit([
      {
        scopeType: 'session',
        scopeId: this.deps.sessionId,
        kind: 'rest_interrupted',
        payload: {
          restStateId: command.restStateId,
          restKindId: activeRest.restKindId
        }
      }
    ]);
  }
}
