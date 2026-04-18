import type { PlayMode } from '../core/types.js';

export function buildStudioPrompt(input: {
  theme: string;
  playMode: PlayMode;
}) {
  return `
Create a campaign starter for ${input.playMode} play.
Theme: ${input.theme}.
Return a title, slug, and synopsis.
`.trim();
}
