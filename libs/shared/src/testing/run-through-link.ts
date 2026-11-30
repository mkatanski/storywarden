import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** How a program run ended: its exit code and what it printed. */
export type ProgramRun = { status: number | null; stdout: string; stderr: string };

/**
 * Runs the built app at `entry` on this Node through a symbolic link to it, as the command that
 * `npm install -g` makes, and waits for it to end. It runs from an empty temporary folder, with an
 * empty environment and stdin a pipe rather than a terminal, so nothing of the developer's reaches
 * it. A run that does not end in time fails the spec.
 */
export function runThroughLink(entry: string, args: readonly string[] = []): ProgramRun {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'storywarden-link-'));

  try {
    const link = path.join(dir, 'storywarden');
    symlinkSync(entry, link);

    const { status, stdout, stderr, error } = spawnSync(process.execPath, [link, ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: {},
      timeout: 15_000
    });

    if (error) throw error;

    return { status, stdout, stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
