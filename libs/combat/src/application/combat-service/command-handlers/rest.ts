import { randomUUID } from 'node:crypto';
import type { CombatMutationResult } from '../../../domain/combat.types';
import type { CombatCommandByKind, CombatCommandHandlers } from '../command-dispatch';
import type { ProgressionCommitter } from '../commit';
import { parseActiveRestMetadata } from '../../../domain/progression-record.types';
import { getActiveRestState, getKnownRestKind } from '../guards';
import { uniqueCharacterSubjects } from '../rest-subjects';
import type { CombatCall, CombatStateReader } from '../types';

/** The session's rest commands: start, complete and interrupt a rest. */
export class RestCommands {
  constructor(
    private readonly combatState: CombatStateReader,
    private readonly committer: ProgressionCommitter
  ) {}

  handlers(): Pick<CombatCommandHandlers, 'start_rest' | 'complete_rest' | 'interrupt_rest'> {
    return {
      start_rest: (call, command) => this.startRest(call, command),
      complete_rest: (call, command) => this.completeRest(call, command),
      interrupt_rest: (call, command) => this.interruptRest(call, command)
    };
  }

  private startRest(
    call: CombatCall,
    command: CombatCommandByKind['start_rest']
  ): CombatMutationResult {
    getKnownRestKind(call.definitions, command.restKindId);
    return this.committer.commit(call, [
      {
        scopeType: 'session',
        scopeId: call.session.sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: command.restStateId ?? randomUUID(),
          restKindId: command.restKindId,
          subjects: command.subjects
        }
      }
    ]);
  }

  private completeRest(
    call: CombatCall,
    command: CombatCommandByKind['complete_rest']
  ): CombatMutationResult {
    const activeRest = getActiveRestState(
      this.combatState,
      call.session.sessionId,
      command.restStateId
    );
    const restKind = getKnownRestKind(call.definitions, activeRest.restKindId);
    const activeRestMetadata = parseActiveRestMetadata(
      activeRest.restStateId,
      activeRest.metadataJson
    );

    return this.committer.commit(call, [
      {
        scopeType: 'session',
        scopeId: call.session.sessionId,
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

  private interruptRest(
    call: CombatCall,
    command: CombatCommandByKind['interrupt_rest']
  ): CombatMutationResult {
    const activeRest = getActiveRestState(
      this.combatState,
      call.session.sessionId,
      command.restStateId
    );

    return this.committer.commit(call, [
      {
        scopeType: 'session',
        scopeId: call.session.sessionId,
        kind: 'rest_interrupted',
        payload: {
          restStateId: command.restStateId,
          restKindId: activeRest.restKindId
        }
      }
    ]);
  }
}
