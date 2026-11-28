import { playModeSchema, type PlayMode } from '@storywarden/campaigns';

export const PLAY_MODES: readonly PlayMode[] = playModeSchema.options;

export function parsePlayMode(value: string): PlayMode | null {
  const parsed = playModeSchema.safeParse(value.trim());

  return parsed.success ? parsed.data : null;
}
