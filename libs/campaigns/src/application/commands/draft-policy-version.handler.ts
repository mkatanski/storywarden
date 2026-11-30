import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import YAML from 'yaml';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { CampaignNotFoundError } from '../../domain/campaign-not-found.error';
import { InvalidPolicyChangeError } from '../../domain/invalid-policy-change.error';
import { acceptedPolicyValues, withPolicyValue } from '../../domain/policy/policy-change';
import { enforcePolicyChangeGuard } from '../../domain/policy/policy-change-guard';
import type { CampaignPolicy } from '../../domain/policy/policy.types';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { CampaignRepository } from '../ports/campaign.repository';
import { PolicyVersionRepository } from '../ports/policy-version.repository';
import { DraftPolicyVersionCommand } from './draft-policy-version.command';
import { appendPolicyChange } from './append-policy-change';

/**
 * The value at `path`, which the owner or the model writes as YAML. A value that is not YAML is
 * refused with the values the path takes, and the parser's error as its cause; a path no change
 * may set is refused before that, by `acceptedPolicyValues`.
 */
function parsePolicyValue(path: string, rawValue: string): unknown {
  let parsed: unknown;

  try {
    parsed = YAML.parse(rawValue);
  } catch (error) {
    throw InvalidPolicyChangeError.notYaml(path, acceptedPolicyValues(path), error);
  }

  if (parsed === undefined) {
    throw InvalidPolicyChangeError.emptyValue();
  }

  return parsed;
}

/**
 * Reads the active policy, sets the value, checks the changed policy against the command's guard,
 * has the campaign draft its next version, and writes that version's lifecycle row, its
 * `policy_change` entry and its file in one transaction, the file last, so a file that cannot be
 * written rolls the row and the entry back; then publishes `PolicyVersionDraftedEvent`.
 */
@CommandHandler(DraftPolicyVersionCommand)
export class DraftPolicyVersionHandler implements ICommandHandler<DraftPolicyVersionCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly campaigns: CampaignRepository,
    private readonly policyVersions: PolicyVersionRepository,
    private readonly files: CampaignPolicyFiles,
    private readonly eventLog: EventLogRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, path, rawValue, guard }: DraftPolicyVersionCommand): Promise<CampaignPolicy> {
    return promiseTry(() => {
      const { campaignId } = session;
      const { campaign, draft } = this.transactions.run(() => {
        const loaded = this.campaigns.load(campaignId);

        if (!loaded) {
          throw new CampaignNotFoundError(campaignId);
        }

        const drafting = this.publisher.mergeObjectContext(loaded);
        const activePolicy = this.files.read(campaignId, drafting.activePolicyVersion);
        const changedPolicy = withPolicyValue(activePolicy, path, parsePolicyValue(path, rawValue));

        enforcePolicyChangeGuard(guard, changedPolicy, () => activePolicy);

        const drafted = {
          ...changedPolicy,
          version: drafting.draftPolicyVersion()
        } satisfies CampaignPolicy;

        this.policyVersions.upsert({ campaignId, version: drafted.version, status: 'draft' });
        appendPolicyChange(this.eventLog, session, {
          changeKind: 'version_created',
          path,
          version: drafted.version
        });
        // A file cannot roll back, so it is written last. A commit that fails after it leaves a
        // file without its row, which the next draft of that number replaces.
        this.files.write(campaignId, drafted);

        return { campaign: drafting, draft: drafted };
      });

      campaign.commit();

      return draft;
    });
  }
}
