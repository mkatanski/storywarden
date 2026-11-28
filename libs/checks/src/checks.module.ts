import type { RuntimeSubjectSheets } from '@storywarden/characters';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { ResolutionSystem } from './application/ports/checks-system-source.port';
import { ResolutionService } from './application/checks.service';

/**
 * The resolution domain at campaign scope: checks, saves, attacks and contests against the pinned
 * module's resolution profiles (none when it has none), on the subjects the campaign can name.
 */
export class ResolutionCampaignModule {
  readonly resolutionService: ResolutionService;

  constructor(
    campaign: CampaignContext,
    system: ResolutionSystem,
    subjectSheets: RuntimeSubjectSheets
  ) {
    this.resolutionService = new ResolutionService(system.resolution?.profiles ?? [], {
      find: (subject) => subjectSheets.find(campaign, subject)
    });
  }
}
