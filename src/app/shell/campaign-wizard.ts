import { buildCampaignDir, ensureCampaignPolicyFile } from '#domains/campaign/campaign-files.js';
import { createCampaignServices } from '../campaign-services.js';
import { createSystemRuntimeSupport } from '#composition/system-runtime-support.js';
import { beginCharacterOnboarding } from './character-onboarding.js';
import { getInstalledSystem, getInstalledSystems } from './installed-systems.js';
import { CHARACTER_ONBOARDING_MESSAGE } from './messages.js';
import type {
  CreateCampaignStep,
  CreateCampaignStepMap,
  ShellContext,
  ShellResponse
} from './types.js';
import { playModeSchema, type PlayMode } from '#domains/campaign/types.js';
import type { ParsedCommand } from '../parse-command.js';

export type CampaignWizardDeps = Pick<
  ShellContext,
  'options' | 'dataDir' | 'campaigns' | 'state'
> & {
  handleCharacterCommand: (command: ParsedCommand) => Promise<ShellResponse | null>;
};

type StepResult = ShellResponse | null | Promise<ShellResponse | null>;

type StepHandler<Current> = (
  deps: CampaignWizardDeps,
  current: Current,
  input: string,
  command: ParsedCommand | null
) => StepResult;

type StepHandlers = {
  [Step in CreateCampaignStep]: StepHandler<CreateCampaignStepMap[Step]>;
};

function answerSystemStep(
  deps: CampaignWizardDeps,
  current: CreateCampaignStepMap['system'],
  input: string,
  command: ParsedCommand | null
): ShellResponse | null {
  if (command) {
    return null;
  }

  const selectedSystem = input.trim();
  const [systemId, systemVersion, ...extra] = selectedSystem.split('@');

  if (!systemId || !systemVersion || extra.length > 0) {
    return { output: 'Enter the system as <system-id>@<version>.' };
  }

  const installedSystem = getInstalledSystems().find(
    (system) => system.id === systemId && system.version === systemVersion
  );

  if (!installedSystem) {
    return {
      output: `Installed system not found: ${selectedSystem}. Use /systems to list installed systems.`
    };
  }

  deps.state.onboarding = {
    kind: 'campaign_create',
    step: 'name',
    systemId: installedSystem.id,
    systemVersion: installedSystem.version
  };

  return { output: 'Campaign name?' };
}

function answerNameStep(
  deps: CampaignWizardDeps,
  current: CreateCampaignStepMap['name'],
  input: string,
  command: ParsedCommand | null
): ShellResponse | null {
  if (command) {
    return null;
  }

  const campaignName = input.trim();

  if (!campaignName) {
    return { output: 'Campaign name cannot be empty.' };
  }

  deps.state.onboarding = {
    ...current,
    step: 'play_mode',
    campaignName
  };

  return { output: 'Play mode? (solo, kids, mixed)' };
}

/** Creates the campaign and its policy file, then hands over to character onboarding. */
function answerPlayModeStep(
  deps: CampaignWizardDeps,
  current: CreateCampaignStepMap['play_mode'],
  input: string,
  command: ParsedCommand | null
): ShellResponse | null {
  if (command) {
    return null;
  }

  const { options, dataDir, campaigns } = deps;
  let playMode: PlayMode;

  try {
    playMode = playModeSchema.parse(input.trim());
  } catch {
    return { output: 'Play mode must be one of: solo, kids, mixed.' };
  }

  const campaignId = campaigns.create({
    name: current.campaignName,
    playMode,
    systemModuleId: current.systemId,
    systemModuleVersion: current.systemVersion,
    activePolicyVersion: 1
  });
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign after creation: ${campaignId}`);
  }

  ensureCampaignPolicyFile({
    campaignDir: buildCampaignDir(dataDir, campaignId),
    locale: campaign.locale,
    version: campaign.activePolicyVersion
  });

  const services = createCampaignServices({
    dataDir,
    campaignId,
    advancementDerivedStateLookup:
      options.advancementDerivedStateLookup ??
      createSystemRuntimeSupport(
        getInstalledSystem(campaign.systemModuleId, campaign.systemModuleVersion)
      ).advancementDerivedStateLookup,
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });

  return beginCharacterOnboarding(deps.state, {
    campaignId,
    campaignName: campaign.name,
    playMode: campaign.playMode,
    services
  });
}

function answerCharacterStep(
  deps: CampaignWizardDeps,
  current: CreateCampaignStepMap['character'],
  input: string,
  command: ParsedCommand | null
): StepResult {
  if (command?.name === 'character') {
    return deps.handleCharacterCommand(command);
  }

  if (!command) {
    return {
      output: current.activeDraft
        ? 'Use /character choose <value> to continue the active character draft.'
        : CHARACTER_ONBOARDING_MESSAGE
    };
  }

  return null;
}

const STEP_HANDLERS: StepHandlers = {
  system: answerSystemStep,
  name: answerNameStep,
  play_mode: answerPlayModeStep,
  character: answerCharacterStep
};

function answerStep<Step extends CreateCampaignStep>(
  deps: CampaignWizardDeps,
  step: Step,
  current: CreateCampaignStepMap[Step],
  input: string,
  command: ParsedCommand | null
): StepResult {
  const handler: StepHandlers[Step] = STEP_HANDLERS[step];

  return handler(deps, current, input, command);
}

/**
 * Feeds input to the active `/campaign create` step. Returns null when the input is not for the
 * wizard, so the shell routes it on.
 */
export async function handleOnboardingInput(
  deps: CampaignWizardDeps,
  input: string,
  command: ParsedCommand | null
): Promise<ShellResponse | null> {
  const { onboarding } = deps.state;

  if (!onboarding) {
    return null;
  }

  return answerStep(deps, onboarding.step, onboarding, input, command);
}
