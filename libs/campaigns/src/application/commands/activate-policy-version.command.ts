import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignPolicy } from '../../domain/policy/policy.types';

/**
 * Make `version` the active policy version of the session's campaign, from the next turn on, and
 * record the change in the session's owner audit.
 */
export class ActivatePolicyVersionCommand extends Command<CampaignPolicy> {
  constructor(
    readonly session: SessionContext,
    readonly version: number
  ) {
    super();
  }
}
