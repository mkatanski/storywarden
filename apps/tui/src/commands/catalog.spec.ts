import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from './catalog';

// Session commands that legitimately do not appear in the terminal guide's
// "Commands" section. Keep this list small and intentional; anything here is
// a known gap the drift guard should not flag.
const SESSION_NOT_IN_GUIDE: ReadonlySet<string> = new Set<string>([
  // `/quit` is documented in the guide; no exclusions needed here.
]);

// Guide commands that intentionally have no catalog entry. The bare
// `/campaign` line is a help pointer for its subcommands (campaign list,
// campaign create, ...), so the catalog covers it via those subcommands
// rather than as a standalone entry.
const GUIDE_NOT_IN_CATALOG: ReadonlySet<string> = new Set<string>(['campaign']);

const GUIDE = 'docs/playing-in-the-terminal.md';
const COMMANDS_HEADING = '## Commands';

function extractCommandsSection(guide: string): string {
  const lines = guide.split('\n');
  const startIndex = lines.findIndex((line) => line.trim() === COMMANDS_HEADING);

  if (startIndex === -1) {
    throw new Error(`Could not find the "${COMMANDS_HEADING}" heading in ${GUIDE}`);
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

const guide = readFileSync(new URL(`../../../../${GUIDE}`, import.meta.url), 'utf8');
const commandsSection = extractCommandsSection(guide);
const guideCommands = extractCommandsFromSection(commandsSection);
const allCatalogCommands = collectAllCatalogCommandNames();

describe('command catalog <-> terminal guide drift guard', () => {
  it('parsed at least one command from the commands section of the guide', () => {
    expect(guideCommands.length).toBeGreaterThan(0);
  });

  it('every session catalog command is documented in the commands section of the guide', () => {
    const guideSet = new Set(guideCommands);
    const missing = COMMAND_CATALOG.session
      .map((entry) => entry.name)
      .filter((name) => !SESSION_NOT_IN_GUIDE.has(name) && !guideSet.has(name));

    expect(
      missing,
      `session catalog entries missing from the "Commands" section of ${GUIDE}: ${missing.join(', ')}`
    ).toEqual([]);
  });

  it('every command in the guide exists in some phase of the catalog', () => {
    const catalogSet = new Set(allCatalogCommands);
    const missing = guideCommands.filter(
      (name) => !GUIDE_NOT_IN_CATALOG.has(name) && !catalogSet.has(name)
    );

    expect(
      missing,
      `commands in the "Commands" section of ${GUIDE} missing from every catalog phase: ${missing.join(', ')}`
    ).toEqual([]);
  });
});
