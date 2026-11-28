import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignPolicy } from '../../domain/policy/policy.types';

/**
 * Write the session's campaign policy, with the field at `path` set to `rawValue` (YAML), as the
 * campaign's next draft version, and record the change in the session's owner audit.
 */
export class DraftPolicyVersionCommand extends Command<CampaignPolicy> {
  constructor(
    readonly session: SessionContext,
    readonly path: string,
    readonly rawValue: string
  ) {
    super();
  }
}
