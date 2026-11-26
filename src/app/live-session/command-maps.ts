import { parseCommand } from '../../terminal/commands.js';
import {
  createAuditCommandHandler,
  createExplainTurnCommandHandler,
  createTranscriptAuditCommandHandler,
  type TranscriptAuditCommandDeps
} from './command-handlers/audit.js';
import { createCampaignCommandHandler } from './command-handlers/campaign.js';
import { createCharacterCommandHandler } from './command-handlers/character.js';
import {
  createCheckpointCommandHandler,
  createTranscriptCheckpointCommandHandler,
  type TranscriptCheckpointCommandDeps
} from './command-handlers/checkpoint.js';
import { createPolicyCommandHandler } from './command-handlers/policy.js';
import { createRulesCommandHandler, type RulesCommandDeps } from './command-handlers/rules.js';
import type { LiveSessionSetup } from './session-setup.js';
import type { LiveCommandHandler, TranscriptCommandHandler } from './types.js';

export type CommandHandlerMap<THandler> = ReadonlyMap<string, THandler>;

export type TranscriptCommandDeps = RulesCommandDeps &
  TranscriptCheckpointCommandDeps &
  TranscriptAuditCommandDeps;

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

/** The slash commands of a live session, each with only the services it needs. */
export function createLiveCommandHandlers(
  setup: LiveSessionSetup
): CommandHandlerMap<LiveCommandHandler> {
  const { storage, campaignRuntime, sessionRuntime, campaignId, sessionId } = setup;
  const { eventLog, rules } = storage;
  const { campaigns, turns, explanations } = storage.repos;

  return new Map<string, LiveCommandHandler>([
    [
      'character',
      createCharacterCommandHandler({
        campaignId,
        sessionId,
        eventLog,
        transaction: storage.transaction,
        toolContext: sessionRuntime.toolContext,
        characterScope: campaignRuntime.characterScope,
        characterService: campaignRuntime.characterService,
        creationService: campaignRuntime.creationService,
        state: setup.state
      })
    ],
    [
      'rules',
      createRulesCommandHandler({
        sessionId,
        rulesPackId: campaignRuntime.rulesPack.id,
        rules,
        eventLog
      })
    ],
    [
      'checkpoint',
      createCheckpointCommandHandler({ saveCheckpoint: sessionRuntime.saveCheckpoint })
    ],
    [
      'campaign',
      createCampaignCommandHandler({
        campaignId,
        sessionId,
        dataDir: setup.dataDir,
        playMode: setup.playMode,
        studio: setup.studio,
        eventLog
      })
    ],
    ['policy', createPolicyCommandHandler({ policyService: setup.policyService })],
    ['audit', createAuditCommandHandler({ sessionId, explanations, eventLog })],
    [
      'explain-turn',
      createExplainTurnCommandHandler({ campaignId, sessionId, campaigns, turns, explanations })
    ]
  ]);
}

/** The slash commands of a transcript session; anything else is echoed as a GM line. */
export function createTranscriptCommandHandlers(
  deps: TranscriptCommandDeps
): CommandHandlerMap<TranscriptCommandHandler> {
  return new Map<string, TranscriptCommandHandler>([
    ['rules', createRulesCommandHandler(deps)],
    ['checkpoint', createTranscriptCheckpointCommandHandler(deps)],
    ['audit', createTranscriptAuditCommandHandler(deps)]
  ]);
}
