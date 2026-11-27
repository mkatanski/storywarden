import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from '#apps/tui/commands/catalog.js';

// Session commands that legitimately do not appear in the README's
// "In the live REPL" listing. Keep this list small and intentional;
// anything here is a known gap the drift guard should not flag.
const SESSION_NOT_IN_README: ReadonlySet<string> = new Set<string>([
  // `/quit` is documented in the README; no exclusions needed here.
]);

// README commands that intentionally have no catalog entry. The bare
// `/campaign` line is a help pointer for its subcommands (campaign list,
// campaign create, ...), so the catalog covers it via those subcommands
// rather than as a standalone entry.
const README_NOT_IN_CATALOG: ReadonlySet<string> = new Set<string>(['campaign']);

function extractLiveReplSection(readme: string): string {
  const lines = readme.split('\n');
  const startIndex = lines.findIndex((line) => line.trim() === 'In the live REPL:');

  if (startIndex === -1) {
    throw new Error('Could not find "In the live REPL:" anchor in README.md');
  }

  const rest = lines.slice(startIndex + 1);
  const endOffset = rest.findIndex((line) => line.startsWith('## '));
  const sectionLines = endOffset === -1 ? rest : rest.slice(0, endOffset);
  return sectionLines.join('\n');
}

const BACKTICKED_SLASH_COMMAND = /`\/([^`]+)`/;

function extractCommandsFromSection(section: string): string[] {
  const names = new Set<string>();

  for (const rawLine of section.split('\n')) {
    const line = rawLine.trim();

    if (!line.startsWith('-')) {
      continue;
    }

    // Find the first backtick-wrapped token that starts with "/".
    const match = BACKTICKED_SLASH_COMMAND.exec(line);

    if (!match) {
      continue;
    }

    const inner = match[1];
    // Strip any <arg> placeholder and trailing whitespace; keep multi-word
    // command names intact (e.g. "campaign end-session", "policy show").
    const nameOnly = inner.split('<')[0].trim();

    if (nameOnly.length > 0) {
      names.add(nameOnly);
    }
  }

  return Array.from(names).sort();
}

function collectAllCatalogCommandNames(): string[] {
  const names = new Set<string>();

  for (const suggestions of Object.values(COMMAND_CATALOG)) {
    for (const suggestion of suggestions) {
      names.add(suggestion.name);
    }
  }

  return Array.from(names).sort();
}

const readme = readFileSync(new URL('../../../../README.md', import.meta.url), 'utf8');
const liveReplSection = extractLiveReplSection(readme);
const readmeCommands = extractCommandsFromSection(liveReplSection);
const allCatalogCommands = collectAllCatalogCommandNames();

describe('command catalog <-> README drift guard', () => {
  it('parsed at least one command from the README live REPL section', () => {
    expect(readmeCommands.length).toBeGreaterThan(0);
  });

  it('every session catalog command is documented in the README live REPL section', () => {
    const readmeSet = new Set(readmeCommands);
    const missing = COMMAND_CATALOG.session
      .map((entry) => entry.name)
      .filter((name) => !SESSION_NOT_IN_README.has(name) && !readmeSet.has(name));

    expect(
      missing,
      `session catalog entries missing from README "In the live REPL" section: ${missing.join(', ')}`
    ).toEqual([]);
  });

  it('every README live REPL command exists in some phase of the catalog', () => {
    const catalogSet = new Set(allCatalogCommands);
    const missing = readmeCommands.filter(
      (name) => !README_NOT_IN_CATALOG.has(name) && !catalogSet.has(name)
    );

    expect(
      missing,
      `README "In the live REPL" commands missing from every catalog phase: ${missing.join(', ')}`
    ).toEqual([]);
  });
});
