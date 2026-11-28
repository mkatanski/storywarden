import { buildGmInstructions, buildGmLifecycleInstructions } from './instructions.js';
import type { GmLifecycleContext, GmRunContext } from './types.js';

function buildLocaleSection(enginePolicy: GmRunContext['enginePolicy']) {
  return typeof enginePolicy.locale === 'string' && enginePolicy.locale.length > 0
    ? `Session locale: ${enginePolicy.locale}\n\n`
    : '';
}

/** The model input for one free-text turn: the GM instructions, the packet and the player input. */
export function buildGmTurnInput(input: string, context: GmRunContext) {
  return `
${buildGmInstructions(context)}

${buildLocaleSection(context.enginePolicy)}Player input:
${input}

Respond as the GM in plain text.
Keep the response immersive and concise enough for terminal play.
Use tools before stating any durable state change or rule outcome.
`.trim();
}

/** The model input for a session opening or wrap-up. */
export function buildGmLifecycleInput(input: string, context: GmLifecycleContext) {
  return `
${buildGmLifecycleInstructions(context)}

${buildLocaleSection(context.enginePolicy)}Lifecycle request:
${input}

Respond as the GM in plain text.
Keep the response immersive and concise enough for terminal play.
Use tools before stating any durable state change or rule outcome.
`.trim();
}
