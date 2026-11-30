import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { expect, runThroughLink } from '@storywarden/shared/testing';

/** The built checker, which the `test` target builds first. */
const BUILT_MODULE_CHECK_ENTRY = fileURLToPath(new URL('../dist/main.js', import.meta.url));

describe('the built module-check', () => {
  it('checks a module when started through a symbolic link, as an installed command is', () => {
    const result = runThroughLink(BUILT_MODULE_CHECK_ENTRY, ['reference-adventure@0.1.0']);

    expect(result.stdout).toBe('OK reference-adventure@0.1.0\n');
    expect(result.status).toBe(0);
  });
});
