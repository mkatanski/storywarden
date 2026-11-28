import { ValueObject } from '@storywarden/shared/domain';

/** How many lines a recap keeps: the most recent exchanges, two lines each. */
const RECAP_LINE_LIMIT = 12;

/**
 * The recap of a session: what was said lately, one `Player: …` or `GM: …` line per message, at
 * most twelve lines. An exchange adds its two lines and drops the oldest ones over the limit; blank
 * lines and the whitespace around a line do not count.
 */
export class Recap extends ValueObject<{ text: string }> {
  private constructor(text: string) {
    super({ text });
  }

  /** A recap as it was stored. */
  static of(text: string): Recap {
    return new Recap(text);
  }

  get text(): string {
    return this.value.text;
  }

  /** This recap with the player's input and the GM's response added. */
  withExchange(playerInput: string, gmResponse: string): Recap {
    const lines = this.value.text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    lines.push(`Player: ${playerInput}`);
    lines.push(`GM: ${gmResponse}`);

    return new Recap(lines.slice(-RECAP_LINE_LIMIT).join('\n'));
  }
}
