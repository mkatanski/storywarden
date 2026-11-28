import { Command } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';

/**
 * Make sure the campaign's session `sessionId` exists, started under `title` when it does not, and
 * has a scene of its own.
 */
export class EnsureSessionCommand extends Command<void> {
  constructor(
    readonly campaign: CampaignContext,
    readonly sessionId: string,
    readonly title: string
  ) {
    super();
  }
}
