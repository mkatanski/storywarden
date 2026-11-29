import type { GmBrief } from './gm-brief';

/**
 * The internal GM's model input for one step of the session: the brief's standing instructions,
 * its session packet, its locale and its request, then how to reply in the terminal.
 */
export function renderGmInput(brief: GmBrief) {
  const localeSection = brief.locale ? `Session locale: ${brief.locale}\n\n` : '';
  const requestHeading = brief.kind === 'turn' ? 'Player input:' : 'Lifecycle request:';

  return `
${brief.instructions}

Current session packet:
${JSON.stringify(brief.contextPacket, null, 2)}

${localeSection}${requestHeading}
${brief.request}

Respond as the GM in plain text.
Keep the response immersive and concise enough for terminal play.
Use tools before stating any durable state change or rule outcome.
`.trim();
}
