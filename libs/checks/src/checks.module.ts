import type { ActorsCampaignModule } from '#domains/actors/index.js';
import type { ResolutionSystem } from './ports.js';
import { ResolutionService } from './service.js';

/**
 * The resolution domain at campaign scope: checks, saves, attacks and contests against the pinned
 * module's resolution profiles (none when it has none), on the subjects the campaign can name.
 */
export class ResolutionCampaignModule {
  readonly resolutionService: ResolutionService;

  constructor(system: ResolutionSystem, actors: ActorsCampaignModule) {
    this.resolutionService = new ResolutionService(
      system.resolution?.profiles ?? [],
      actors.subjectSheets
    );
  }
}
