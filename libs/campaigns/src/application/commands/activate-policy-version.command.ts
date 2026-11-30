import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { PolicyChangeGuard } from '../../domain/policy/policy-change-guard';
import type { CampaignPolicy } from '../../domain/policy/policy.types';

/**
 * Make `version` the active policy version of the session's campaign, from the next turn on, and
 * record the change in the session's owner audit. `guard` is the guard the activation runs under,
 * which the caller chooses: `kidSafetyFloor` refuses a version whose kid safety level is lower
 * than the active version's.
 */
export class ActivatePolicyVersionCommand extends Command<CampaignPolicy> {
  constructor(
    readonly session: SessionContext,
    readonly version: number,
    readonly guard: PolicyChangeGuard
  ) {
    super();
  }
}
