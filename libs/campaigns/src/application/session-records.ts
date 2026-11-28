import type { CharacterRepository } from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import type { SceneState } from '../domain/scene.types';

const DIALOGUE_EVENT_KINDS = new Set(['player_input', 'gm_response']);
const RECAP_LINE_LIMIT = 12;

export const DEFAULT_SCENE_STATE: SceneState = {
  locationId: 'camp',
  title: 'At Camp',
  summary: 'The party regroups while the next scene takes shape.',
  activeNpcIds: [],
  openThreads: [],
  round: 0
};

function coerceStringArray(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value.map((entry) => String(entry));
}

export function appendRecap(previous: string, input: string, output: string) {
  const lines = previous
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  lines.push(`Player: ${input}`);
  lines.push(`GM: ${output}`);

  return lines.slice(-RECAP_LINE_LIMIT).join('\n');
}

export function coerceSceneState(input: Record<string, unknown>, current: SceneState): SceneState {
  const round =
    typeof input.round === 'number' && Number.isInteger(input.round) && input.round >= 0
      ? input.round
      : current.round;
  const next = {
    locationId:
      typeof input.locationId === 'string' && input.locationId.trim()
        ? input.locationId
        : current.locationId,
    title: typeof input.title === 'string' && input.title.trim() ? input.title : current.title,
    summary: typeof input.summary === 'string' ? input.summary : current.summary,
    activeNpcIds: coerceStringArray(input.activeNpcIds, current.activeNpcIds),
    openThreads: coerceStringArray(input.openThreads, current.openThreads),
    round
  } satisfies SceneState;

  if (!next.locationId.trim() || !next.title.trim()) {
    throw new Error('Scene updates must include non-empty location and title');
  }

  return next;
}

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
  campaignId: string;
  recap: string;
  scene: SceneState;
  sessionId: string;
  /** The party: checkpoint saving passes the campaign's character scope. */
  characters: Pick<CharacterRepository, 'listSummaries'>;
  events: EventLogRepository;
}) {
  return {
    party: input.characters.listSummaries(input.campaignId),
    recap: input.recap,
    recentDialogue: listRecentDialogue(input.events, input.sessionId, 8),
    scene: input.scene
  };
}
