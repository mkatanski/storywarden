import { Module } from '@nestjs/common';
import { CharactersModule } from '@storywarden/characters';
import { ChecksService } from './application/checks.service';
import { CheckLookup } from './application/checks-service/lookup';

/**
 * The checks context: checks, saves, attacks and contests, resolved in the campaign of each call
 * against the resolution profiles of the module it is pinned to, on the subjects the campaign can
 * name. It injects `ChecksSystemSource`, which game-systems implements and the application binds.
 * The dice are a pure function of the seed and need no provider.
 */
@Module({
  // A check reads its subjects' sheets: the campaign's characters and its encounter entities.
  imports: [CharactersModule],
  providers: [CheckLookup, ChecksService],
  exports: [ChecksService]
})
export class ChecksModule {}
