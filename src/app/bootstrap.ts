import type { EnvInput } from '#infra/config/env.js';
import { createLiveCommandHandlers, findCommandHandler } from './live-session/command-maps.js';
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
