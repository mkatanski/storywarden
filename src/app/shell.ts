import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCampaignServices, type CampaignServices } from './campaign-services.js';
import { createLiveSession } from './bootstrap.js';
import { COMMAND_CATALOG, type CommandSuggestion } from './command-catalog.js';
import { createLocalStudio } from './studio.js';
import { createSystemRuntimeSupport } from './system-runtime-support.js';
import { loadConfig } from '../config/env.js';
import { playModeSchema, type PlayMode } from '../core/types.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { assertSafePathSegment } from '../filesystem/path-segment.js';
import { discoverInstalledModules } from '../modules/discovery.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { buildDefaultCampaignPolicyFileContents } from '../policy/default-policy.js';
import { parseCommand, type ParsedCommand } from '../terminal/commands.js';
import { promiseTry } from '../core/promise-try.js';

type EnvInput = Record<string, string | undefined>;

type LiveSessionOptions = NonNullable<Parameters<typeof createLiveSession>[1]>;
type ShellOptions = {
  advancementDerivedStateLookup?: LiveSessionOptions['advancementDerivedStateLookup'];
  generateCharacterSuggestion?: LiveSessionOptions['generateCharacterSuggestion'];
  generateDraft?: LiveSessionOptions['generateDraft'];
  runNarration?: LiveSessionOptions['runNarration'];
  runLifecycleNarration?: LiveSessionOptions['runLifecycleNarration'];
};

type ShellResponse = {
  output: string;
};

type AttachedSession = ReturnType<typeof createLiveSession>;
type CharacterDraft = Awaited<ReturnType<CampaignServices['creationService']['startDraft']>>;

type CreateCampaignState =
  | { kind: 'campaign_create'; step: 'system' }
  | {
      kind: 'campaign_create';
      step: 'name';
      systemId: string;
      systemVersion: string;
    }
  | {
      kind: 'campaign_create';
      step: 'play_mode';
      systemId: string;
      systemVersion: string;
      campaignName: string;
    }
  | {
      kind: 'campaign_create';
      step: 'character';
      campaignId: string;
      campaignName: string;
      playMode: PlayMode;
      services: CampaignServices;
      activeDraft: CharacterDraft | null;
    };

type ShellState = {
  activeCampaignId: string | null;
  activeSessionId: string | null;
  attachedSession: AttachedSession | null;
};

export type Phase =
  | 'idle'
  | 'campaign_create:system'
  | 'campaign_create:name'
  | 'campaign_create:play_mode'
  | 'campaign_create:character'
  | 'session';

export type ShellViewState = {
  phase: Phase;
  activeCampaign: { id: string; name: string } | undefined;
  activeSession: { id: string; title: string } | undefined;
  systemModule: { id: string; version: string } | undefined;
  playMode: PlayMode | undefined;
  onboardingStep: string | undefined;
};

const SYSTEMS_ROOT = new URL('../../systems/', import.meta.url);
const CHARACTER_ONBOARDING_MESSAGE =
  'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.';
const NO_ACTIVE_CAMPAIGN_MESSAGE =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';
const NO_ACTIVE_SESSION_MESSAGE =
  'No active session. Use /campaign create or /campaign resume <campaign-id>.';

function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

function buildCampaignDir(dataDir: string, campaignId: string) {
  return path.join(dataDir, 'campaigns', assertSafePathSegment(campaignId, 'campaignId'));
}

function ensureCampaignPolicyFile(input: {
  dataDir: string;
  campaignId: string;
  locale: string;
  version: number;
}) {
  const campaignDir = buildCampaignDir(input.dataDir, input.campaignId);
  const policyDir = path.join(campaignDir, 'policy');
  const policyFile = path.join(policyDir, `policy.v${input.version}.yaml`);

  if (fs.existsSync(policyFile)) {
    return policyFile;
  }

  fs.mkdirSync(policyDir, { recursive: true });
  fs.writeFileSync(
    policyFile,
    buildDefaultCampaignPolicyFileContents({
      locale: input.locale,
      version: input.version
    }),
    'utf8'
  );

  return policyFile;
}

function renderCampaignHelp() {
  return [
    'Campaign commands:',
    '/campaign list',
    '/campaign create',
    '/campaign resume <campaign-id>',
    '/campaign end-session',
    '/campaign status',
    '/campaign draft <theme>'
  ].join('\n');
}

export type CliShell = ReturnType<typeof createCliShell>;

export function createCliShell(env: EnvInput, options: ShellOptions = {}) {
  const config = loadConfig(env);
  const dataDir = path.resolve(config.dataDir);
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const sessions = createSessionRepository(db);
  const state: ShellState = {
    activeCampaignId: null,
    activeSessionId: null,
    attachedSession: null
  };
  let onboarding: CreateCampaignState | null = null;

  function getInstalledSystems() {
    return discoverInstalledModules(SYSTEMS_ROOT).map((entry) =>
      loadSystemModule(toDirectoryUrl(entry.rootDir))
    );
  }

  function getInstalledSystem(systemModuleId: string, systemModuleVersion: string) {
    const system = getInstalledSystems().find(
      (candidate) => candidate.id === systemModuleId && candidate.version === systemModuleVersion
    );

    if (!system) {
      throw new Error(`Installed system not found: ${systemModuleId}@${systemModuleVersion}`);
    }

    return system;
  }

  function getWelcomeMessage() {
    return [
      'No active campaign or session.',
      'Use /systems to list installed systems.',
      'Use /campaign list to view saved campaigns.',
      'Use /campaign create to start a new campaign.',
      'Use /campaign resume <campaign-id> to reconnect.'
    ].join('\n');
  }

  function listSystems(): Promise<ShellResponse> {
    return promiseTry(() => {
      const systems = getInstalledSystems();

      return {
        output:
          systems.length === 0
            ? 'No installed systems.'
            : systems
                .map(
                  (system) =>
                    `${system.displayName} (${system.id}@${system.version}) | default=${system.defaultLocale} | locales=${system.supportedLocales.join(', ')}`
                )
                .join('\n')
      };
    });
  }

  function beginCharacterOnboarding(input: {
    campaignId: string;
    campaignName: string;
    playMode: PlayMode;
    services: CampaignServices;
  }) {
    onboarding = {
      kind: 'campaign_create',
      step: 'character',
      campaignId: input.campaignId,
      campaignName: input.campaignName,
      playMode: input.playMode,
      services: input.services,
      activeDraft: null
    };
    state.activeCampaignId = input.campaignId;
    state.activeSessionId = null;
    state.attachedSession = null;

    return { output: CHARACTER_ONBOARDING_MESSAGE };
  }

  function buildNextSessionTitle(campaignId: string) {
    return `Session ${sessions.listByCampaign(campaignId).length + 1}`;
  }

  async function attachToCampaignSession(input: {
    campaignId: string;
    campaignName: string;
    playMode: PlayMode;
    preferredOpeningKind: 'new_session' | 'resume';
  }) {
    const openSession = sessions.getLatestOpenByCampaign(input.campaignId);
    const previousSession = openSession
      ? null
      : (sessions.listByCampaign(input.campaignId)[0] ?? null);
    const sessionTitle = openSession?.title ?? buildNextSessionTitle(input.campaignId);
    const sessionId =
      openSession?.id ??
      sessions.create({
        campaignId: input.campaignId,
        title: sessionTitle
      });
    const openingKind = openSession ? 'resume' : input.preferredOpeningKind;
    const runtimeSupport = servicesForCampaign(input.campaignId).runtimeSupport;

    if (!openSession && previousSession) {
      if (previousSession.recap) {
        sessions.updateRecap(sessionId, previousSession.recap);
      }

      const previousScene = sessions.getSceneState(previousSession.id);

      if (previousScene) {
        sessions.setSceneState(sessionId, previousScene);
      }
    }

    const attachedSession = createLiveSession(env, {
      campaignId: input.campaignId,
      campaignName: input.campaignName,
      playMode: input.playMode,
      dataDir,
      sessionId,
      sessionTitle,
      runNarration: options.runNarration,
      runLifecycleNarration: options.runLifecycleNarration,
      advancementDerivedStateLookup:
        options.advancementDerivedStateLookup ?? runtimeSupport.advancementDerivedStateLookup,
      generateCharacterSuggestion: options.generateCharacterSuggestion,
      generateDraft: options.generateDraft
    });
    onboarding = null;

    try {
      const opening = await attachedSession.runSessionOpening(openingKind);

      state.activeCampaignId = input.campaignId;
      state.activeSessionId = sessionId;
      state.attachedSession = attachedSession;

      return opening;
    } catch (error) {
      if (!openSession) {
        sessions.close(sessionId);
      }
      state.activeCampaignId = input.campaignId;
      state.activeSessionId = null;
      state.attachedSession = null;
      throw error;
    }
  }

  function servicesForCampaign(campaignId: string) {
    const campaign = campaigns.get(campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${campaignId}`);
    }

    return {
      campaign,
      runtimeSupport: createSystemRuntimeSupport(
        getInstalledSystem(campaign.systemModuleId, campaign.systemModuleVersion)
      )
    };
  }

  async function finishOnboardingIfReady() {
    if (!onboarding || onboarding.kind !== 'campaign_create' || onboarding.step !== 'character') {
      return null;
    }

    if (onboarding.services.listPlayableCharacters().length === 0) {
      return null;
    }

    return attachToCampaignSession({
      campaignId: onboarding.campaignId,
      campaignName: onboarding.campaignName,
      playMode: onboarding.playMode,
      preferredOpeningKind: 'new_session'
    });
  }

  async function handleOnboardingCharacterCommand(
    command: ParsedCommand
  ): Promise<ShellResponse | null> {
    if (!onboarding || onboarding.kind !== 'campaign_create' || onboarding.step !== 'character') {
      return null;
    }

    if (command.name !== 'character') {
      return null;
    }

    const [action, ...rest] = command.args;

    if (action === 'import') {
      const templateId = rest.join(' ').trim();

      if (!templateId) {
        return { output: 'Usage: /character import <template-id>' };
      }

      onboarding.services.characterService.importLibraryCharacter({
        campaignId: onboarding.campaignId,
        templateId
      });

      return (await finishOnboardingIfReady()) ?? { output: 'Character imported.' };
    }

    if (action === 'create') {
      const seedPrompt = rest.join(' ').trim();

      if (!seedPrompt) {
        return { output: 'Usage: /character create <prompt>' };
      }

      const activeDraft = await onboarding.services.creationService.startDraft({
        seedPrompt
      });

      onboarding = {
        ...onboarding,
        activeDraft
      };

      return {
        output: activeDraft.nextPrompt ?? 'Character draft started.'
      };
    }

    if (action === 'choose') {
      const selection = rest.join(' ').trim();

      if (!onboarding.activeDraft || !onboarding.activeDraft.currentStepId) {
        return { output: 'No active character draft.' };
      }

      if (!selection) {
        return { output: 'Usage: /character choose <option-id>' };
      }

      const stepId = onboarding.activeDraft.currentStepId;
      let activeDraft: CharacterDraft;

      try {
        activeDraft = await Promise.resolve(
          onboarding.services.creationService.applyChoice({
            draft: onboarding.activeDraft,
            stepId,
            optionId: selection
          })
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        if (!message.includes('does not support options')) {
          throw error;
        }

        activeDraft = onboarding.services.creationService.applyValue({
          draft: onboarding.activeDraft,
          stepId,
          value: selection
        });
      }

      if (!activeDraft.currentStepId) {
        onboarding.services.characterService.persistCompletedDraft({
          campaignId: onboarding.campaignId,
          draft: activeDraft
        });
        onboarding = {
          ...onboarding,
          activeDraft: null
        };

        return (await finishOnboardingIfReady()) ?? { output: 'Character draft completed.' };
      }

      onboarding = {
        ...onboarding,
        activeDraft
      };

      return {
        output: activeDraft.nextPrompt ?? 'Character draft continued.'
      };
    }

    return { output: 'Usage: /character <import|create|choose>' };
  }

  async function handleOnboardingInput(
    input: string,
    command: ParsedCommand | null
  ): Promise<ShellResponse | null> {
    if (!onboarding || onboarding.kind !== 'campaign_create') {
      return null;
    }

    if (onboarding.step === 'system') {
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

      onboarding = {
        kind: 'campaign_create',
        step: 'name',
        systemId: installedSystem.id,
        systemVersion: installedSystem.version
      };

      return { output: 'Campaign name?' };
    }

    if (onboarding.step === 'name') {
      if (command) {
        return null;
      }

      const campaignName = input.trim();

      if (!campaignName) {
        return { output: 'Campaign name cannot be empty.' };
      }

      onboarding = {
        ...onboarding,
        step: 'play_mode',
        campaignName
      };

      return { output: 'Play mode? (solo, kids, mixed)' };
    }

    if (onboarding.step === 'play_mode') {
      if (command) {
        return null;
      }

      let playMode: PlayMode;

      try {
        playMode = playModeSchema.parse(input.trim());
      } catch {
        return { output: 'Play mode must be one of: solo, kids, mixed.' };
      }

      const campaignId = campaigns.create({
        name: onboarding.campaignName,
        playMode,
        systemModuleId: onboarding.systemId,
        systemModuleVersion: onboarding.systemVersion,
        activePolicyVersion: 1
      });
      const campaign = campaigns.get(campaignId);

      if (!campaign) {
        throw new Error(`Missing campaign after creation: ${campaignId}`);
      }

      ensureCampaignPolicyFile({
        dataDir,
        campaignId,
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

      return beginCharacterOnboarding({
        campaignId,
        campaignName: campaign.name,
        playMode: campaign.playMode,
        services
      });
    }

    if (onboarding.step === 'character') {
      if (command?.name === 'character') {
        return handleOnboardingCharacterCommand(command);
      }

      if (!command) {
        return {
          output: onboarding.activeDraft
            ? 'Use /character choose <value> to continue the active character draft.'
            : CHARACTER_ONBOARDING_MESSAGE
        };
      }
    }

    return null;
  }

  async function handleCampaignCommand(input: string, args: string[]): Promise<ShellResponse> {
    const [action, ...rest] = args;

    if (!action) {
      return { output: renderCampaignHelp() };
    }

    if (action === 'list') {
      const rows = campaigns.list();

      return {
        output:
          rows.length === 0
            ? 'No campaigns.'
            : rows
                .map((campaign) => {
                  const latestSession = sessions.listByCampaign(campaign.id)[0] ?? null;
                  const latestSessionSummary = latestSession
                    ? `latest-session=${latestSession.title} [${latestSession.status}]`
                    : 'latest-session=none';

                  return [
                    `${campaign.name} (${campaign.id})`,
                    `${campaign.systemModuleId}@${campaign.systemModuleVersion}`,
                    `play=${campaign.playMode}`,
                    latestSessionSummary
                  ].join(' | ');
                })
                .join('\n')
      };
    }

    if (action === 'create') {
      if (state.attachedSession) {
        return { output: 'A session is already active.' };
      }

      if (onboarding) {
        return { output: 'Campaign onboarding is already in progress.' };
      }

      onboarding = {
        kind: 'campaign_create',
        step: 'system'
      };
      state.activeCampaignId = null;
      state.activeSessionId = null;

      return {
        output:
          'Choose a system by typing <system-id>@<version>. Start with /systems if you need a list.'
      };
    }

    if (action === 'resume') {
      if (state.attachedSession) {
        return { output: 'A session is already active.' };
      }

      if (onboarding) {
        return { output: 'Campaign onboarding is already in progress.' };
      }

      const campaignId = rest[0]?.trim();

      if (!campaignId) {
        return { output: 'Usage: /campaign resume <campaign-id>' };
      }

      let services: CampaignServices;

      try {
        services = createCampaignServices({
          dataDir,
          campaignId,
          advancementDerivedStateLookup:
            options.advancementDerivedStateLookup ??
            servicesForCampaign(campaignId).runtimeSupport.advancementDerivedStateLookup,
          generateCharacterSuggestion: options.generateCharacterSuggestion
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        if (message.startsWith('Missing campaign:')) {
          return { output: `Campaign not found: ${campaignId}` };
        }

        throw error;
      }

      if (services.listPlayableCharacters().length === 0) {
        return beginCharacterOnboarding({
          campaignId,
          campaignName: services.campaign.name,
          playMode: services.campaign.playMode,
          services
        });
      }

      return attachToCampaignSession({
        campaignId,
        campaignName: services.campaign.name,
        playMode: services.campaign.playMode,
        preferredOpeningKind: 'new_session'
      });
    }

    if (action === 'status') {
      if (!state.activeCampaignId) {
        return { output: NO_ACTIVE_CAMPAIGN_MESSAGE };
      }

      return {
        output: [
          `Campaign: ${state.activeCampaignId}`,
          `Session: ${state.activeSessionId ?? 'none'}`
        ].join('\n')
      };
    }

    if (action === 'end-session') {
      if (!state.attachedSession || !state.activeSessionId) {
        return { output: 'No active session.' };
      }

      let wrapUpOutput = '';

      try {
        wrapUpOutput = (await state.attachedSession.runSessionWrapUp()).output;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        wrapUpOutput = `GM wrap-up failed: ${message}`;
      }

      sessions.close(state.activeSessionId);
      state.activeSessionId = null;
      state.attachedSession = null;

      return {
        output: `${wrapUpOutput}\n\nSession ended.`.trim()
      };
    }

    if (action === 'draft') {
      if (!state.activeCampaignId) {
        return { output: 'No active campaign. Use /campaign resume <campaign-id> first.' };
      }

      const theme = rest.join(' ').trim();

      if (!theme) {
        return { output: 'Usage: /campaign draft <theme>' };
      }

      const activeCampaign = campaigns.get(state.activeCampaignId);

      if (!activeCampaign) {
        throw new Error(`Missing campaign: ${state.activeCampaignId}`);
      }

      const studio = createLocalStudio(env, {
        campaignId: state.activeCampaignId,
        campaignName: activeCampaign.name,
        dataDir,
        generateDraft: options.generateDraft,
        playMode: activeCampaign.playMode
      });
      const result = await studio.generateCampaign({
        rootDir: path.join(dataDir, 'campaigns', state.activeCampaignId),
        theme,
        playMode: activeCampaign.playMode
      });

      return { output: `Campaign drafted: ${result.title}` };
    }

    if (state.attachedSession) {
      return state.attachedSession.handleInput(input);
    }

    return { output: renderCampaignHelp() };
  }

  async function handleInput(input: string): Promise<ShellResponse> {
    const command = parseCommand(input);

    if (command?.name === 'systems') {
      return listSystems();
    }

    const onboardingResponse = await handleOnboardingInput(input, command);

    if (onboardingResponse) {
      return onboardingResponse;
    }

    if (command?.name === 'campaign') {
      return handleCampaignCommand(input, command.args);
    }

    if (state.attachedSession) {
      return state.attachedSession.handleInput(input);
    }

    return { output: NO_ACTIVE_SESSION_MESSAGE };
  }

  type Campaign = NonNullable<ReturnType<typeof campaigns.get>>;

  function viewFromCampaign(campaign: Campaign | undefined): Partial<ShellViewState> {
    if (!campaign) {
      return {};
    }

    return {
      activeCampaign: { id: campaign.id, name: campaign.name },
      systemModule: {
        id: campaign.systemModuleId,
        version: campaign.systemModuleVersion
      },
      playMode: campaign.playMode
    };
  }

  function buildOnboardingView(current: CreateCampaignState, phase: Phase): ShellViewState {
    const base: ShellViewState = {
      phase,
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: current.step
    };

    if (current.step === 'system') {
      return base;
    }

    if (current.step === 'name' || current.step === 'play_mode') {
      return {
        ...base,
        systemModule: {
          id: current.systemId,
          version: current.systemVersion
        }
      };
    }

    if (current.step === 'character') {
      const campaign = campaigns.get(current.campaignId);

      if (campaign) {
        return {
          ...base,
          ...viewFromCampaign(campaign),
          playMode: current.playMode
        };
      }

      return {
        ...base,
        activeCampaign: {
          id: current.campaignId,
          name: current.campaignName
        },
        playMode: current.playMode
      };
    }

    return base;
  }

  function getState(): ShellViewState {
    const phase: Phase = onboarding
      ? (`campaign_create:${onboarding.step}` as Phase)
      : state.attachedSession === null
        ? 'idle'
        : 'session';

    if (onboarding) {
      return buildOnboardingView(onboarding, phase);
    }

    const campaign = state.activeCampaignId
      ? (campaigns.get(state.activeCampaignId) ?? undefined)
      : undefined;
    const session =
      state.activeCampaignId && state.activeSessionId
        ? sessions
            .listByCampaign(state.activeCampaignId)
            .find((entry) => entry.id === state.activeSessionId)
        : undefined;

    return {
      phase,
      activeCampaign: undefined,
      activeSession: session ? { id: session.id, title: session.title } : undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined,
      ...viewFromCampaign(campaign)
    };
  }

  function getAvailableCommands(): CommandSuggestion[] {
    return COMMAND_CATALOG[getState().phase];
  }

  function dispose() {
    if (db.open) {
      db.close();
    }
  }

  return {
    getWelcomeMessage,
    handleInput,
    getState,
    getAvailableCommands,
    dispose
  };
}
