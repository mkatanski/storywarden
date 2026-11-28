import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CharactersModule } from '@storywarden/characters';
import { ChecksService } from './application/checks.service';
import { CheckLookup } from './application/checks-service/lookup';
import { ChecksTools } from './presenters/mcp/checks.tools';
import { DiceTools } from './presenters/mcp/dice.tools';

/**
 * The checks context: checks, saves, attacks and contests, resolved in the campaign of each call
 * against the resolution profiles of the module it is pinned to, on the subjects the campaign can
 * name; and the dice and check tools. It injects `ChecksSystemSource`, which game-systems
 * implements and the application binds. The dice are a pure function of the seed and need no
 * service.
 */
@Module({
  // A check reads its subjects' sheets: the campaign's characters and its encounter entities. The
  // check tools log every result to the event log.
  imports: [AuditModule, CharactersModule],
  providers: [CheckLookup, ChecksService, DiceTools, ChecksTools],
  exports: [ChecksService, DiceTools, ChecksTools]
})
export class ChecksModule {}
