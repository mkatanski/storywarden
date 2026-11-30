import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { expect, runThroughLink } from '@storywarden/shared/testing';

/** The built TUI, which the `test` target builds first. */
const BUILT_TUI_ENTRY = fileURLToPath(new URL('../dist/main.js', import.meta.url));

describe('the built TUI', () => {
  it('runs when started through a symbolic link, as an installed command is', () => {
    // From a folder without a `.env` and with stdin not a terminal, it stops at the TTY check.
    const result = runThroughLink(BUILT_TUI_ENTRY);

    expect(result.stderr).toContain(
      "Storywarden TUI requires a TTY. Drive the use cases programmatically through PlayModule's StorywardenService."
    );
    expect(result.status).toBe(1);
  });
});
