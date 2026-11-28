import type { CharacterSummary } from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import type { SceneState } from '../domain/scene.types';

const DIALOGUE_EVENT_KINDS = new Set(['player_input', 'gm_response']);

export function listRecentDialogue(eventLog: EventLogRepository, sessionId: string, limit: number) {
  return eventLog
    .listRecent(sessionId, limit)
    .reverse()
    .flatMap((event) => {
      if (!DIALOGUE_EVENT_KINDS.has(event.kind)) {
        return [];
      }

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

export function listCheckpointLabels(
  eventLog: EventLogRepository,
  sessionId: string,
  limit: number
) {
  const labels = new Set<string>();

  for (const event of eventLog.listRecent(sessionId, limit).reverse()) {
    if (event.kind !== 'checkpoint_saved' || typeof event.payload !== 'object' || !event.payload) {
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
    recentDialogue: listRecentDialogue(input.events, input.sessionId, 8),
    scene: input.scene
  };
}
