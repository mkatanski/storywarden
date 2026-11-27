import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { z } from 'zod';
import { APPS, DOMAIN_ALLOWLIST, LAYER_RULES, PLUGINS } from '../../eslint/boundaries.mjs';
import { expect } from '../support/expect.js';

/**
 * The boundary rules are generated from the tables in `eslint/boundaries.mjs`. A folder missing
 * from them gets no rules at all, so every folder of `src/`, `src/domains/`, `src/apps/` and
 * `src/plugins/` must be listed.
 */

const repoRoot = new URL('../../', import.meta.url);
const srcDir = new URL('src/', repoRoot);

function entries(dir: URL, kind: 'directories' | 'files') {
  return fs
    .readdirSync(fileURLToPath(dir), { withFileTypes: true })
    .filter((entry) => (kind === 'directories' ? entry.isDirectory() : !entry.isDirectory()))
    .map((entry) => entry.name)
    .sort();
}

describe('src/ layout', () => {
  it('lists every top-level folder of src/ in LAYER_RULES', () => {
    expect(entries(srcDir, 'directories')).toEqual(Object.keys(LAYER_RULES).sort());
  });

  it('gives every top-level folder of src/ an import alias', () => {
    const { imports } = z
      .object({ imports: z.record(z.string(), z.string()) })
      .parse(JSON.parse(fs.readFileSync(new URL('package.json', repoRoot), 'utf8')));

    expect(Object.keys(imports).sort()).toEqual(
      entries(srcDir, 'directories').map((folder) => `#${folder}/*`)
    );
  });

  it('lists every domain in DOMAIN_ALLOWLIST', () => {
    expect(entries(new URL('domains/', srcDir), 'directories')).toEqual(
      Object.keys(DOMAIN_ALLOWLIST).sort()
    );
  });

  it('lists every app under src/apps/ in APPS', () => {
    expect(entries(new URL('apps/', srcDir), 'directories')).toEqual([...APPS].sort());
  });

  it('lists every plugin under src/plugins/ in PLUGINS', () => {
    expect(entries(new URL('plugins/', srcDir), 'directories')).toEqual([...PLUGINS].sort());
  });

  it('keeps no files directly in src/', () => {
    expect(entries(srcDir, 'files')).toEqual([]);
  });

  it('keeps no files directly in src/plugins/, only plugin folders', () => {
    expect(entries(new URL('plugins/', srcDir), 'files')).toEqual([]);
  });
});
