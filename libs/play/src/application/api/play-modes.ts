import { playModeSchema, type PlayMode } from '@storywarden/campaigns';

export function parsePlayMode(value: string): PlayMode | null {
  const parsed = playModeSchema.safeParse(value.trim());

  return parsed.success ? parsed.data : null;
}
