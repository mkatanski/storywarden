import type { CharacterSummary } from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import type { SceneState } from '../domain/scene.types';

const DIALOGUE_EVENT_KINDS = ['player_input', 'gm_response'] as const;

/**
 * How many of the session's latest dialogue events, the player's inputs and the GM's responses,
 * its recent dialogue holds, however many other events came between them.
 */
const RECENT_DIALOGUE_EVENT_LIMIT = 8;

/**
 * The session's recent dialogue, oldest first: its last `RECENT_DIALOGUE_EVENT_LIMIT` player
 * inputs and GM responses, each a `Player:` or `GM:` line, as every GM context, the session brief
 * and a checkpoint snapshot show it. Tool events between them count for nothing.
 */
export function listRecentDialogue(eventLog: EventLogRepository, sessionId: string) {
  return eventLog
    .listLatest(sessionId, { kinds: DIALOGUE_EVENT_KINDS, limit: RECENT_DIALOGUE_EVENT_LIMIT })
    .reverse()
    .flatMap((event) => {
      if (typeof event.payload !== 'object' || !event.payload) {
        return [];
      }

      const text = (event.payload as { text?: unknown }).text;

      if (typeof text !== 'string' || !text.trim()) {
        return [];
      }

      return event.kind === 'player_input' ? [`Player: ${text}`] : [`GM: ${text}`];
    });
}

/** The labels of the session's latest `limit` checkpoints, oldest first, each label once. */
export function listCheckpointLabels(
  eventLog: EventLogRepository,
  sessionId: string,
  limit: number
) {
  const labels = new Set<string>();
  const saved = eventLog.listLatest(sessionId, { kinds: ['checkpoint_saved'], limit });

  for (const event of saved.reverse()) {
    if (typeof event.payload !== 'object' || !event.payload) {
      continue;
    }

    const label = (event.payload as { label?: unknown }).label;

    if (typeof label === 'string' && label.trim()) {
      labels.add(label);
    }
  }

  return Array.from(labels);
}

export function buildCheckpointSnapshot(input: {
  /** The campaign's characters, as its character scope lists them. */
  party: CharacterSummary[];
  recap: string;
  scene: SceneState;
  sessionId: string;
  events: EventLogRepository;
}) {
  return {
    party: input.party,
    recap: input.recap,
    recentDialogue: listRecentDialogue(input.events, input.sessionId),
    scene: input.scene
  };
}
