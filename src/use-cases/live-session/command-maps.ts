import type { SessionHandle } from '../api/handles.js';
import { parseCommand } from '../parse-command.js';
import {
  createAuditCommandHandler,
  createExplainTurnCommandHandler
} from './command-handlers/audit.js';
import { createCampaignCommandHandler } from './command-handlers/campaign.js';
import { createCharacterCommandHandler } from './command-handlers/character.js';
import { createCheckpointCommandHandler } from './command-handlers/checkpoint.js';
import { createPolicyCommandHandler } from './command-handlers/policy.js';
import { createRulesCommandHandler } from './command-handlers/rules.js';
import type { LiveCommandHandler } from './types.js';

export type CommandHandlerMap<THandler> = ReadonlyMap<string, THandler>;

/**
 * Finds the handler for a slash command. Free text and unknown commands return null, so the
 * caller treats them as a normal turn.
 */
export function findCommandHandler<THandler>(
  handlers: CommandHandlerMap<THandler>,
  input: string
): { handler: THandler; args: string[] } | null {
  const command = parseCommand(input);
  const handler = command ? handlers.get(command.name) : undefined;

  return command && handler ? { handler, args: command.args } : null;
}

/**
 * The slash commands of a live session. Transitional: each handler parses its arguments, calls the
 * session handle and formats today's text. Removed together with `handleInput`.
 */
export function createLiveCommandHandlers(
  session: SessionHandle
): CommandHandlerMap<LiveCommandHandler> {
  return new Map<string, LiveCommandHandler>([
    ['character', createCharacterCommandHandler({ characters: session.characters })],
    ['rules', createRulesCommandHandler(session)],
    ['checkpoint', createCheckpointCommandHandler(session)],
    ['campaign', createCampaignCommandHandler(session)],
    ['policy', createPolicyCommandHandler(session)],
    ['audit', createAuditCommandHandler(session)],
    ['explain-turn', createExplainTurnCommandHandler(session)]
  ]);
}
