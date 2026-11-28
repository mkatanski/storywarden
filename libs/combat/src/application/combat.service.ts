import { Injectable } from '@nestjs/common';
import { EventLogRepository } from '@storywarden/audit';
import {
  CharacterEffectExpiry,
  CharacterScope,
  RecoveryStateService
} from '@storywarden/characters';
import { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { emptyCombatDefinitions } from '../domain/combat-definitions';
import type {
  CombatCommand,
  CombatDefinitionsDocument,
  CombatMutationResult,
  CombatSnapshot
} from '../domain/combat.types';
import { CombatProjector } from './combat-projector';
import {
  dispatchCombatCommand,
  type CombatCommandHandlers
} from './combat-service/command-dispatch';
import { CombatCommands } from './combat-service/command-handlers/combat';
import { RestCommands } from './combat-service/command-handlers/rest';
import { TimeAndTravelCommands } from './combat-service/command-handlers/time-and-travel';
import { ProgressionCommitter } from './combat-service/commit';
import { ProgressionSideEffects } from './combat-service/side-effects';
import { CombatStateRepository } from './ports/combat-state.repository';
import { CombatSystemSource } from './ports/combat-system-source.port';
import { ProgressionRepository } from './ports/progression.repository';

/**
 * Runs the combat commands of every session: combat, initiative, time, travel and rest. Each
 * command is checked against the session's combat state and the cadence definitions of the module
 * its campaign is pinned to, then committed as progression records in one transaction.
 */
@Injectable()
export class CombatService {
  private readonly handlers: CombatCommandHandlers;

  constructor(
    progression: ProgressionRepository,
    combatState: CombatStateRepository,
    private readonly projector: CombatProjector,
    eventLog: EventLogRepository,
    private readonly systems: CombatSystemSource,
    characterScope: CharacterScope,
    characterEffectExpiry: CharacterEffectExpiry,
    recoveryService: RecoveryStateService,
    transaction: TransactionRunner
  ) {
    const committer = new ProgressionCommitter({
      progression,
      projector,
      eventLog,
      transaction,
      sideEffects: new ProgressionSideEffects({
        combatState,
        characterScope,
        characterEffectExpiry,
        recoveryService
      })
    });

    this.handlers = {
      ...new CombatCommands(combatState, committer).handlers(),
      ...new TimeAndTravelCommands(committer).handlers(),
      ...new RestCommands(combatState, committer).handlers()
    };
  }

  getCombatState(session: SessionContext): CombatSnapshot {
    return this.projector.buildSnapshot(session.sessionId, this.definitionsOf(session));
  }

  /** Runs the command in the session; its records and event carry the session's turn. */
  execute(session: SessionContext, command: CombatCommand): Promise<CombatMutationResult> {
    return promiseTry(() =>
      dispatchCombatCommand(
        this.handlers,
        { session, definitions: this.definitionsOf(session) },
        command.kind,
        command
      )
    );
  }

  /** The pinned module's cadence definitions, or empty definitions when it has none. */
  private definitionsOf(session: SessionContext): CombatDefinitionsDocument {
    return this.systems.get(session.system).cadence?.definitions ?? emptyCombatDefinitions();
  }
}
