import path from 'node:path';
import { handleCampaignCommand } from './cli-shell/campaign-commands.js';
import { handleOnboardingInput, type CampaignWizardDeps } from './cli-shell/campaign-wizard.js';
import {
  finishOnboardingIfReady,
  handleOnboardingCharacterCommand,
  type CharacterCommandDeps
} from './cli-shell/character-onboarding.js';
import { listSystems } from './cli-shell/installed-systems.js';
import { getWelcomeMessage, NO_ACTIVE_SESSION_MESSAGE } from './cli-shell/messages.js';
import type {
  ShellContext,
  ShellOptions,
  ShellResponse,
  ShellViewState
} from './cli-shell/types.js';
import { buildShellViewState, listAvailableCommands } from './cli-shell/view-state.js';
import type { CommandSuggestion } from './command-catalog.js';
import { loadConfig, type EnvInput } from '../config/env.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { parseCommand } from '../terminal/commands.js';

export type { Phase, ShellViewState } from './cli-shell/types.js';

export type CliShell = ReturnType<typeof createCliShell>;

export function createCliShell(env: EnvInput, options: ShellOptions = {}) {
  const config = loadConfig(env);
  const dataDir = path.resolve(config.dataDir);
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));

  runMigrations(db);

  const context: ShellContext = {
    env,
    options,
    dataDir,
    campaigns: createCampaignRepository(db),
    sessions: createSessionRepository(db),
    state: {
      activeCampaignId: null,
      activeSessionId: null,
      attachedSession: null,
      onboarding: null
    }
  };
  const characterCommands: CharacterCommandDeps = {
    state: context.state,
    finishOnboardingIfReady: () => finishOnboardingIfReady(context)
  };
  const campaignWizard: CampaignWizardDeps = {
    options,
    dataDir,
    campaigns: context.campaigns,
    state: context.state,
    handleCharacterCommand: (command) =>
      handleOnboardingCharacterCommand(characterCommands, command)
  };

  async function handleInput(input: string): Promise<ShellResponse> {
    const command = parseCommand(input);

    if (command?.name === 'systems') {
      return listSystems();
    }

    const onboardingResponse = await handleOnboardingInput(campaignWizard, input, command);

    if (onboardingResponse) {
      return onboardingResponse;
    }

    if (command?.name === 'campaign') {
      return handleCampaignCommand(context, input, command.args);
    }

    if (context.state.attachedSession) {
      return context.state.attachedSession.handleInput(input);
    }

    return { output: NO_ACTIVE_SESSION_MESSAGE };
  }

  function getState(): ShellViewState {
    return buildShellViewState(context);
  }

  function getAvailableCommands(): CommandSuggestion[] {
    return listAvailableCommands(context);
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
