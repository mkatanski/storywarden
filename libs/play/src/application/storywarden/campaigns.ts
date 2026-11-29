import type { CampaignOnboarding, CreateCampaignInput, ResumeOutcome } from '../api/handles.types';
import type {
  CampaignNotFound,
  EmptyCampaignName,
  SystemNotInstalled,
  UseCaseResult
} from '../api/results.types';
import { SetUpCampaignCommand } from '../commands/set-up-campaign.command';
import { GetCampaignToPlayQuery } from '../queries/get-campaign-to-play.query';
import { createCampaignOnboarding } from './onboarding';
import { openCampaignSession } from './session-opening';
import type { StorywardenContext } from './storywarden.types';

/**
 * Creates a campaign pinned to an installed system, with its policy file (`SetUpCampaignCommand`),
 * and returns its onboarding handle. Nothing is created when the name is blank or the system is not
 * installed, and building the onboarding handle afterwards reads and writes nothing, so a failure
 * never leaves a campaign behind that a retry would create again.
 */
export async function createCampaign(
  context: StorywardenContext,
  input: CreateCampaignInput
): Promise<UseCaseResult<CampaignOnboarding, SystemNotInstalled | EmptyCampaignName>> {
  const created = await context.commandBus.execute(new SetUpCampaignCommand(input));

  return created.ok
    ? { ok: true, value: createCampaignOnboarding(context, created.value) }
    : created;
}

/**
 * Resumes a campaign: back into onboarding while it has no playable character, otherwise into
 * its session (the open one, or the next one) with the opening narration. A campaign pinned to a
 * missing system fails with `Installed system not found: <id>@<version>`.
 */
export async function resumeCampaign(
  context: StorywardenContext,
  campaignId: string
): Promise<UseCaseResult<ResumeOutcome, CampaignNotFound>> {
  const found = await context.queryBus.execute(new GetCampaignToPlayQuery(campaignId));

  if (!found.ok) {
    return found;
  }

  const campaign = found.value;
  const onboarding = createCampaignOnboarding(context, campaign);

  if (!(await onboarding.characters.hasPlayableCharacter())) {
    return { ok: true, value: { kind: 'onboarding', onboarding } };
  }

  const { session, opening } = await openCampaignSession(context, campaign);

  return { ok: true, value: { kind: 'session', session, opening } };
}
