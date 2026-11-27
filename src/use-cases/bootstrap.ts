import type { EnvInput } from '#infra/config/env.js';
import { createLiveCommandHandlers, findCommandHandler } from './live-session/command-maps.js';
import { createLiveNarration } from './live-session/narration.js';
import { createSessionHandle } from './live-session/session-handle.js';
import { setUpLiveSession } from './live-session/session-setup.js';
import type { LiveSession, LiveSessionOptions, SessionInputResult } from './live-session/types.js';

export type { LiveSession } from './live-session/types.js';

/**
 * Opens (or resumes) a campaign session backed by SQLite and returns its typed handle. The
 * transitional `handleInput` sends slash commands to their text adapters and anything else to a
 * GM turn.
 */
export function createLiveSession(env: EnvInput, options: LiveSessionOptions = {}): LiveSession {
  const setup = setUpLiveSession(env, options);
  const { config, dataFile, storage, sessionId } = setup;
  const narration = createLiveNarration(setup, options);
  const handle = createSessionHandle(setup, narration);
  const commandHandlers = createLiveCommandHandlers(handle);

  async function handleInput(input: string): Promise<SessionInputResult> {
    const command = findCommandHandler(commandHandlers, input);

    if (command) {
      return await command.handler(command.args);
    }

    return { output: (await handle.runGmTurn(input)).text };
  }

  return {
    ...handle,
    dataFile,
    model: config.model,
    runOpening: narration.runOpening,
    listEvents(limit = 50) {
      return storage.eventLog.listRecent(sessionId, limit).reverse();
    },
    handleInput
  };
}
