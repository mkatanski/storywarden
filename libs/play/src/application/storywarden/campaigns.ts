import { CreateCampaignCommand, GetCampaignQuery } from '@storywarden/campaigns';
import { GetSystemModuleQuery, ListInstalledSystemsQuery } from '@storywarden/game-systems';
import type { CampaignOnboarding, CreateCampaignInput, ResumeOutcome } from '../api/handles.types';
import type {
  CampaignNotFound,
  EmptyCampaignName,
  SystemNotInstalled,
  UseCaseResult
} from '../api/results.types';
import { createCampaignOnboarding } from './onboarding';
import { openCampaignSession } from './session-opening';
import { findInstalledSystem } from './systems';
import type { StorywardenContext } from './storywarden.types';

/**
 * Creates a campaign pinned to an installed system, with its policy file, and returns its
 * onboarding handle. Nothing is created when the name is blank or the system is not installed.
 * The system check loads the module before anything is written, the campaign row rolls back when
 * its policy file cannot be written, and building the onboarding handle afterwards reads and
 * writes nothing, so a failure never leaves a campaign behind that a retry would create again.
 */
export async function createCampaign(
  context: StorywardenContext,
  input: CreateCampaignInput
): Promise<UseCaseResult<CampaignOnboarding, SystemNotInstalled | EmptyCampaignName>> {
  const { systemId, systemVersion, playMode } = input;
  const name = input.name.trim();

  const installed = await context.queryBus.execute(new ListInstalledSystemsQuery());

  if (!findInstalledSystem(installed, systemId, systemVersion)) {
    return { ok: false, error: { kind: 'system_not_installed', systemId, systemVersion } };
  }

  if (!name) {
    return { ok: false, error: { kind: 'empty_campaign_name' } };
  }

  const campaign = await context.commandBus.execute(
    new CreateCampaignCommand({
      name,
      playMode,
      pin: { systemModuleId: systemId, systemModuleVersion: systemVersion }
    })
  );

  return { ok: true, value: createCampaignOnboarding(context, campaign) };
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
  const campaign = await context.queryBus.execute(new GetCampaignQuery(campaignId));

  if (!campaign) {
    return { ok: false, error: { kind: 'campaign_not_found', campaignId } };
  }

  await context.queryBus.execute(
    new GetSystemModuleQuery({
      systemModuleId: campaign.systemModuleId,
      systemModuleVersion: campaign.systemModuleVersion
    })
  );

  const onboarding = createCampaignOnboarding(context, campaign);

  if (!(await onboarding.characters.hasPlayableCharacter())) {
    return { ok: true, value: { kind: 'onboarding', onboarding } };
  }

  const { session, opening } = await openCampaignSession(context, campaign);

  return { ok: true, value: { kind: 'session', session, opening } };
}
