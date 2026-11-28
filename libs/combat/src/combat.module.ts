import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { CombatProjector } from './application/combat-projector';
import { CombatService } from './application/combat.service';
import { CombatantRemover } from './application/combatant-remover';
import { CombatStateRepository } from './application/ports/combat-state.repository';
import { ProgressionRepository } from './application/ports/progression.repository';
import { DrizzleCombatStateRepository } from './infrastructure/persistence/drizzle-combat-state.repository';
import { DrizzleProgressionRepository } from './infrastructure/persistence/drizzle-progression.repository';
import { CombatTools } from './presenters/mcp/combat.tools';

/**
 * The combat context: the progression records of every session and the combat state projected
 * from them, the combat service that runs combat, time, travel and rest commands in the session
 * of each call, the combatant removal characters calls through its `CombatantRemoval` port, and the
 * combat tools.
 * It injects `CombatSystemSource`, which game-systems implements and the application binds.
 */
@Module({
  // The commit mirrors each command to the event log; time, rounds and rests change the
  // characters' effects and resources.
  imports: [AuditModule, CharactersModule],
  providers: [
    { provide: CombatStateRepository, useClass: DrizzleCombatStateRepository },
    { provide: ProgressionRepository, useClass: DrizzleProgressionRepository },
    CombatProjector,
    CombatService,
    CombatantRemover,
    CombatTools
  ],
  exports: [CombatService, CombatantRemover, CombatTools]
})
export class CombatModule {}
