import type { RuntimeSubjectSheets } from '@storywarden/characters';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { ChecksSystem } from './application/ports/checks-system-source.port';
import { ChecksService } from './application/checks.service';

/**
 * The resolution domain at campaign scope: checks, saves, attacks and contests against the pinned
 * module's resolution profiles (none when it has none), on the subjects the campaign can name.
 */
export class ResolutionCampaignModule {
  readonly checksService: ChecksService;

  constructor(
    campaign: CampaignContext,
    system: ChecksSystem,
    subjectSheets: RuntimeSubjectSheets
  ) {
    this.checksService = new ChecksService(system.resolution?.profiles ?? [], {
      find: (subject) => subjectSheets.find(campaign, subject)
    });
  }
}
