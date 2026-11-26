import { loadConfig, type EnvInput } from '../config/env.js';
import type { AppConfig } from '../core/types.js';
import { promiseTry } from '../core/promise-try.js';
import { loadPinnedSystemModule } from '../modules/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '../modules/module-root.js';
import { createRulesPackFromModule } from '../rules/rules-pack.js';
import { openStorage } from '../runtime/index.js';
import {
  createLiveCommandHandlers,
  createTranscriptCommandHandlers,
  findCommandHandler
} from './live-session/command-maps.js';
import {
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
} from './live-session/defaults.js';
import { createLiveNarration } from './live-session/narration.js';
import { setUpLiveSession } from './live-session/session-setup.js';
import type { LiveSessionOptions, SessionInputResult } from './live-session/types.js';

/**
 * Opens (or resumes) a campaign session backed by SQLite. Slash commands go to their handler;
 * anything else is a GM turn.
 */
export function createLiveSession(env: EnvInput, options: LiveSessionOptions = {}) {
  const setup = setUpLiveSession(env, options);
  const { config, dataFile, storage, sessionId } = setup;
  const narration = createLiveNarration(setup, options);
  const commandHandlers = createLiveCommandHandlers(setup);

  async function handleInput(input: string): Promise<SessionInputResult> {
    const command = findCommandHandler(commandHandlers, input);

    if (command) {
      return await command.handler(command.args);
    }

    return narration.runGmTurn(input);
  }

  return {
    dataFile,
    handleInput,
    runSessionOpening: narration.runSessionOpening,
    runSessionWrapUp: narration.runSessionWrapUp,
    listEvents(limit = 50) {
      return storage.eventLog.listRecent(sessionId, limit).reverse();
    },
    model: config.model,
    sessionId
  };
}

/** An in-memory session for transcript tests: no GM, every free-text input is echoed. */
export function createTranscriptSession(env: EnvInput = { OPENAI_API_KEY: 'test-key' }) {
  const config: AppConfig = loadConfig(env);
  const { rules, eventLog, checkpoints: checkpointService } = openStorage(':memory:');
  const sessionId = 'test-session';
  const checkpoints: Array<{ id: string; label: string }> = [];
  const system = loadPinnedSystemModule(
    DEFAULT_SYSTEMS_ROOT,
    DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
  );

  const rulesPack = createRulesPackFromModule(system);
  const rulesPackId = rulesPack.id;

  rules.indexPack(rulesPack);

  const commandHandlers = createTranscriptCommandHandlers({
    sessionId,
    rulesPackId,
    rules,
    eventLog,
    checkpointService,
    checkpoints
  });

  function handleInput(input: string, transcript: string[]): SessionInputResult {
    const command = findCommandHandler(commandHandlers, input);

    if (command) {
      return command.handler(command.args, transcript);
    }

    const output = `GM> ${input}`;
    eventLog.append(sessionId, 'turn_processed', { input });

    return { output };
  }

  return {
    checkpoints,
    handleInput,
    listEvents(limit = 50) {
      return eventLog.listRecent(sessionId, limit).reverse();
    },
    model: config.model
  };
}

export function runTranscript(inputs: string[]) {
  return promiseTry(() => {
    const session = createTranscriptSession();
    const outputs: string[] = [];

    for (const [index, input] of inputs.entries()) {
      const result = session.handleInput(input, inputs.slice(0, index + 1));
      outputs.push(result.output);
    }

    return {
      outputs,
      checkpoints: session.checkpoints,
      events: session.listEvents(50),
      model: session.model
    };
  });
}
