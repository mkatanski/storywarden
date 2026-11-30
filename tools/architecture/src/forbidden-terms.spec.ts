import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { workspaceRoot } from './testing/workspace';

/**
 * Keeps out of the repo the names that must not come back: the project's earlier working name, the
 * trademark of the game the 5e module draws on, and links into the private issue tracker. It reads
 * every file git tracks or would track (an untracked file that no `.gitignore` excludes), so a new
 * file fails here before its first commit, and it checks each file's path as well as its text.
 * Every file git does not ignore is an input of this project's `test` target, so Nx runs it again
 * after a change to any file, a doc included.
 */

/**
 * Matched in any case, anywhere in a file's text or path. The space in a term matches any white
 * space, so a term that prose wraps onto the next line is still found.
 */
const FORBIDDEN_TERMS = [
  // The project's earlier working name, in the spellings it had as a package and folder name, in
  // prose, and as the prefix of its environment variables. The project is Storywarden now.
  'codex-dm',
  'codex dm',
  'codex_dm',
  // The trademark of the game the 5e module draws on, its spelled-out name, and the ids the module
  // and its plugin had. The SRD 5.2.1 is licensed under CC-BY-4.0, which grants no trademark, so
  // the module and its plugin carry trademark-free ids (srd5e-basic, srd5e-v1) and texts say "5e".
  'd&d',
  'dungeons',
  'dnd5e',
  'dnd-srd',
  'dnd_srd',
  // Links into the issue tracker's workspace, which is private: an outside reader cannot open
  // them. A comment names an issue by its id instead.
  'linear.app/'
];

/** The one folder where the terms stay: the historical records keep the names of their time. */
const EXCLUDED_FOLDER = 'docs/history/';

/** This file names the terms, so the search skips it too. */
const THIS_FILE = path
  .relative(workspaceRoot, fileURLToPath(import.meta.url))
  .split(path.sep)
  .join('/');

/** `word` with every character that means something in a pattern escaped. */
function literal(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FORBIDDEN = new RegExp(
  FORBIDDEN_TERMS.map((term) => term.split(' ').map(literal).join('\\s+')).join('|'),
  'gi'
);

/** The forbidden terms in `text`, as they are spelled there. */
function termsIn(text: string): string[] {
  return [...text.matchAll(FORBIDDEN)].map(([term]) => term);
}

/** The number of each line of `text` on which a forbidden term starts, once per line. */
function lineNumbersOfTerms(text: string): number[] {
  const numbers = [...text.matchAll(FORBIDDEN)].map(
    (match) => text.slice(0, match.index).split('\n').length
  );
  return [...new Set(numbers)];
}

/** Every file git tracks or would track, as a path from the workspace root. */
function repoFiles(): string[] {
  const listing = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: workspaceRoot, encoding: 'utf8' }
  );
  return [...new Set(listing.split('\0').filter((file) => file !== ''))];
}

/** The text of `file`, or none for a binary file, a symbolic link or a deleted file. */
function textOf(file: string): string | undefined {
  const absolute = path.join(workspaceRoot, file);
  // A symbolic link's target is read under its own path; a file deleted from the working tree but
  // still in the index has no text.
  if (!lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) return undefined;
  const content = readFileSync(absolute);
  // Git's test for a binary file: a NUL byte in its first 8000 bytes.
  return content.subarray(0, 8000).includes(0) ? undefined : content.toString('utf8');
}

/** Each match in `file`: `path: the path` for its path, `path:line: text` for a line. */
function matchesIn(file: string): string[] {
  const inPath = termsIn(file).length > 0 ? [`${file}: the path`] : [];
  const text = textOf(file);
  if (text === undefined) return inPath;
  const lines = text.split('\n');
  const inLines = lineNumbersOfTerms(text).map(
    (number) => `${file}:${String(number)}: ${lines[number - 1].trim()}`
  );
  return [...inPath, ...inLines];
}

describe('the forbidden terms', () => {
  it(`appear in no file and no path outside ${EXCLUDED_FOLDER}`, () => {
    const files = repoFiles();
    // An empty listing would pass without reading anything.
    expect(files).toContain('package.json');

    const searched = files.filter(
      (file) => !file.startsWith(EXCLUDED_FOLDER) && file !== THIS_FILE
    );

    expect(searched.flatMap(matchesIn)).toEqual([]);
  });

  it.each([
    ['packages @codex-dm/core and codex-dm', ['codex-dm', 'codex-dm']],
    ['Codex DM runs the GM', ['Codex DM']],
    ['CODEX_DM_PROVIDER=openai_api', ['CODEX_DM']],
    ['Play D&D tonight', ['D&D']],
    ['DUNGEONS', ['DUNGEONS']],
    ['systems/dnd5e-basic/1.0.0/module.yaml', ['dnd5e']],
    ['@storywarden/plugin-dnd-srd-v1', ['dnd-srd']],
    ['DND_SRD_V1', ['DND_SRD']],
    ['see https://linear.app/example/issue/EX-1', ['linear.app/']]
  ])('are found in "%s"', (text, terms) => {
    expect(termsIn(text)).toEqual(terms);
  });

  it.each([
    'This work includes material from the SRD 5.2.1 by Wizards of the Coast LLC',
    'available at https://www.dndbeyond.com/srd',
    'a dungeon below the keep',
    'the Codex runtime is gone',
    'systems/srd5e-basic/ and libs/plugins/srd5e-v1/',
    'the Linear issue EX-1',
    'linear.application'
  ])('leave "%s" alone', (text) => {
    expect(termsIn(text)).toEqual([]);
  });

  it('report a term that prose wraps onto the next line on the line where it starts', () => {
    const text = 'The GM\nran on Codex\n  DM before.\nCodex DM, and D&D.\n';

    expect(lineNumbersOfTerms(text)).toEqual([2, 4]);
  });
});
