import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { CheckSubjects } from './application/check-subjects';
import { ResolveAttackHandler } from './application/commands/resolve-attack.handler';
import { ResolveCheckHandler } from './application/commands/resolve-check.handler';
import { ResolveContestHandler } from './application/commands/resolve-contest.handler';
import { ResolveSaveHandler } from './application/commands/resolve-save.handler';
import { RollDiceHandler } from './application/commands/roll-dice.handler';
import { DiceSeeds } from './application/ports/dice-seeds.port';
import { GetCheckProfileHandler } from './application/queries/get-check-profile.handler';
import { CryptoDiceSeeds } from './infrastructure/crypto-dice-seeds';
import { ChecksTools } from './presenters/mcp/checks.tools';
import { DiceTools } from './presenters/mcp/dice.tools';

/**
 * The checks context: checks, saves, attacks and contests, resolved in the campaign of each call
 * against the resolution profiles of the module it is pinned to, on the subjects the campaign can
 * name; free dice rolls; and the dice and check tools. Each resolution and each roll is a command,
 * and the profile lookup a query, whose handlers the buses of the root module's `CqrsModule` find
 * here. Every roll draws its seed from `DiceSeeds`, bound here to Node's secure random source, so
 * no caller picks what the dice show; specs override it with fixed seeds. It injects
 * `ChecksSystemSource`, which game-systems implements and the application binds.
 */
@Module({
  // A check reads its subjects' sheets: the campaign's characters and its encounter entities. Each
  // resolution and each roll logs its result to the event log.
  imports: [AuditModule, CharactersModule],
  providers: [
    { provide: DiceSeeds, useClass: CryptoDiceSeeds },
    CheckSubjects,
    GetCheckProfileHandler,
    ResolveCheckHandler,
    ResolveSaveHandler,
    ResolveAttackHandler,
    ResolveContestHandler,
    RollDiceHandler,
    DiceTools,
    ChecksTools
  ],
  exports: [DiceTools, ChecksTools]
})
export class ChecksModule {}
