import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { CheckSubjects } from './application/check-subjects';
import { ResolveAttackHandler } from './application/commands/resolve-attack.handler';
import { ResolveCheckHandler } from './application/commands/resolve-check.handler';
import { ResolveContestHandler } from './application/commands/resolve-contest.handler';
import { ResolveSaveHandler } from './application/commands/resolve-save.handler';
import { GetCheckProfileHandler } from './application/queries/get-check-profile.handler';
import { ChecksTools } from './presenters/mcp/checks.tools';
import { DiceTools } from './presenters/mcp/dice.tools';

/**
 * The checks context: checks, saves, attacks and contests, resolved in the campaign of each call
 * against the resolution profiles of the module it is pinned to, on the subjects the campaign can
 * name; and the dice and check tools. Each resolution is a command, and the profile lookup a query,
 * whose handlers the buses of the root module's `CqrsModule` find here. It injects
 * `ChecksSystemSource`, which game-systems implements and the application binds. The dice are a
 * pure function of the seed and need no handler.
 */
@Module({
  // A check reads its subjects' sheets: the campaign's characters and its encounter entities. Each
  // resolution logs its result to the event log.
  imports: [AuditModule, CharactersModule],
  providers: [
    CheckSubjects,
    GetCheckProfileHandler,
    ResolveCheckHandler,
    ResolveSaveHandler,
    ResolveAttackHandler,
    ResolveContestHandler,
    DiceTools,
    ChecksTools
  ],
  exports: [DiceTools, ChecksTools]
})
export class ChecksModule {}
