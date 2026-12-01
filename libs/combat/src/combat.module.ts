import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { AddCombatantHandler } from './application/commands/add-combatant.handler';
import { AdvanceRoundHandler } from './application/commands/advance-round.handler';
import { AdvanceTimeHandler } from './application/commands/advance-time.handler';
import { CombatChanges } from './application/commands/combat-changes';
import { CompleteRestHandler } from './application/commands/complete-rest.handler';
import { ConsumeActionSlotHandler } from './application/commands/consume-action-slot.handler';
import { EndCombatHandler } from './application/commands/end-combat.handler';
import { EndCombatTurnHandler } from './application/commands/end-combat-turn.handler';
import { InterruptRestHandler } from './application/commands/interrupt-rest.handler';
import { ProgressionSideEffects } from './application/commands/progression-side-effects';
import { RemoveCombatantHandler } from './application/commands/remove-combatant.handler';
import { SetInitiativeOrderHandler } from './application/commands/set-initiative-order.handler';
import { SetTravelPaceHandler } from './application/commands/set-travel-pace.handler';
import { StartCombatHandler } from './application/commands/start-combat.handler';
import { StartCombatTurnHandler } from './application/commands/start-combat-turn.handler';
import { StartRestHandler } from './application/commands/start-rest.handler';
import { CombatantRemover } from './application/combatant-remover';
import { CombatSessionEncounters } from './application/combat-session-encounters';
import { CombatSessionRepository } from './application/ports/combat-session.repository';
import { CombatStateRepository } from './application/ports/combat-state.repository';
import { ProgressionRepository } from './application/ports/progression.repository';
import { GetCombatStateHandler } from './application/queries/get-combat-state.handler';
import { DrizzleCombatSessionRepository } from './infrastructure/persistence/drizzle-combat-session.repository';
import { DrizzleCombatStateRepository } from './infrastructure/persistence/drizzle-combat-state.repository';
import { DrizzleProgressionRepository } from './infrastructure/persistence/drizzle-progression.repository';
import { CombatTools } from './presenters/mcp/combat.tools';

/**
 * The combat context: each session's combat as an event-sourced `CombatSession`, whose events are
 * the progression records and whose read model is the projected combat state; the commands that
 * change it and the query that reads it, whose handlers the buses of the root module's
 * `CqrsModule` find here; the combatant removal and the started encounters that characters reads
 * through its `CombatantRemoval` and `SessionEncounters` ports; and the combat tools. It injects
 * `CombatSystemSource`, which game-systems implements and the application binds.
 */
@Module({
  // Each command mirrors its commit to the event log; time and rounds change the runtime subjects'
  // effects, and rests the resting characters' effects and resources.
  imports: [AuditModule, CharactersModule],
  providers: [
    { provide: CombatStateRepository, useClass: DrizzleCombatStateRepository },
    { provide: ProgressionRepository, useClass: DrizzleProgressionRepository },
    { provide: CombatSessionRepository, useClass: DrizzleCombatSessionRepository },
    ProgressionSideEffects,
    CombatChanges,
    StartCombatHandler,
    EndCombatHandler,
    AddCombatantHandler,
    RemoveCombatantHandler,
    SetInitiativeOrderHandler,
    AdvanceRoundHandler,
    StartCombatTurnHandler,
    EndCombatTurnHandler,
    ConsumeActionSlotHandler,
    AdvanceTimeHandler,
    SetTravelPaceHandler,
    StartRestHandler,
    CompleteRestHandler,
    InterruptRestHandler,
    GetCombatStateHandler,
    CombatantRemover,
    CombatSessionEncounters,
    CombatTools
  ],
  exports: [CombatantRemover, CombatSessionEncounters, CombatTools]
})
export class CombatModule {}
