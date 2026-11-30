import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runsAsProgram } from './runs-as-program';

describe('runsAsProgram', () => {
  let dir: string;
  let program: string;
  /** The URL Node gives the program's module: the URL of its real path. */
  let programUrl: string;

  beforeEach(() => {
    // The temporary folder itself may lie behind a link (`/var` on macOS), so the program's real
    // path starts at the folder's.
    dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'storywarden-program-')));
    program = path.join(dir, 'app', 'main.js');
    mkdirSync(path.dirname(program));
    writeFileSync(program, '');
    programUrl = pathToFileURL(program).href;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('holds for the path of the module itself', () => {
    expect(runsAsProgram(programUrl, program)).toBe(true);
  });

  it('holds for a path through a symbolic link to the module', () => {
    const link = path.join(dir, 'storywarden');
    symlinkSync(program, link);

    expect(runsAsProgram(programUrl, link)).toBe(true);
  });

  it('holds for a path through a folder reached by a symbolic link', () => {
    const linkedFolder = path.join(dir, 'linked-app');
    symlinkSync(path.dirname(program), linkedFolder, 'dir');

    expect(runsAsProgram(programUrl, path.join(linkedFolder, 'main.js'))).toBe(true);
  });

  it('does not hold when Node was started with another file', () => {
    const other = path.join(dir, 'other.js');
    writeFileSync(other, '');

    expect(runsAsProgram(programUrl, other)).toBe(false);
  });

  it('does not hold when Node was started with no file', () => {
    expect(runsAsProgram(programUrl, undefined)).toBe(false);
  });
});
