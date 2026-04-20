import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config/env.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { discoverInstalledModules } from '../modules/discovery.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { parseCommand } from '../terminal/commands.js';

type EnvInput = Record<string, string | undefined>;

type ShellResponse = {
  output: string;
};

type AttachedSession = {
  handleInput: (input: string) => Promise<ShellResponse>;
};

type ShellState = {
  activeCampaignId: string | null;
  activeSessionId: string | null;
  attachedSession: AttachedSession | null;
};

const SYSTEMS_ROOT = new URL('../../systems/', import.meta.url);
const NO_ACTIVE_CAMPAIGN_MESSAGE =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';
const NO_ACTIVE_SESSION_MESSAGE =
  'No active session. Use /campaign create or /campaign resume <campaign-id>.';

function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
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

export function createCliShell(env: EnvInput) {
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

  function getWelcomeMessage() {
    return [
      'No active campaign or session.',
      'Use /systems to list installed systems.',
      'Use /campaign list to view saved campaigns.',
      'Use /campaign create to start a new campaign.',
      'Use /campaign resume <campaign-id> to reconnect.'
    ].join('\n');
  }

  async function listSystems(): Promise<ShellResponse> {
    const systems = discoverInstalledModules(SYSTEMS_ROOT).map((entry) =>
      loadSystemModule(toDirectoryUrl(entry.rootDir))
    );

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
  }

  async function handleCampaignCommand(args: string[]): Promise<ShellResponse> {
    const [action] = args;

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

    return { output: renderCampaignHelp() };
  }

  async function handleInput(input: string): Promise<ShellResponse> {
    const command = parseCommand(input);

    if (command?.name === 'systems') {
      return listSystems();
    }

    if (command?.name === 'campaign') {
      return handleCampaignCommand(command.args);
    }

    if (state.attachedSession) {
      return state.attachedSession.handleInput(input);
    }

    return { output: NO_ACTIVE_SESSION_MESSAGE };
  }

  return {
    getWelcomeMessage,
    handleInput
  };
}
