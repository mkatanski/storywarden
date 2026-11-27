import { playModeSchema } from '#domains/campaign/index.js';
import type { PlayMode } from '#domains/campaign/index.js';

export const PLAY_MODES: readonly PlayMode[] = playModeSchema.options;

export function parsePlayMode(value: string): PlayMode | null {
  const parsed = playModeSchema.safeParse(value.trim());

  return parsed.success ? parsed.data : null;
}
