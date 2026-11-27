import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafePathSegment } from '#infra/filesystem/path-segment.js';

function readIfPresent(filePath: string) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8').trim() : null;
}

export function resolvePromptBundle(input: {
  campaignDir: URL;
  locale: string;
  modulePromptsRoot: URL;
  defaultLocale: string;
  fragments: string[];
  optionalFragments?: string[];
}) {
  const campaignDir = fileURLToPath(input.campaignDir);
  const modulePromptsRoot = fileURLToPath(input.modulePromptsRoot);
  const locale = assertSafePathSegment(input.locale, 'locale');

  const resolveFragment = (fragment: string) => {
    const fileName = `${fragment}.md`;

    return (
      readIfPresent(path.join(campaignDir, 'prompts', locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, input.defaultLocale, fileName))
    );
  };

  const requiredEntries = input.fragments.map((fragment) => {
    const value = resolveFragment(fragment);

    if (!value) {
      throw new Error(`Missing prompt fragment: ${fragment}`);
    }

    return [fragment, value] as const;
  });

  const optionalEntries = (input.optionalFragments ?? []).flatMap((fragment) => {
    const value = resolveFragment(fragment);

    return value ? ([[fragment, value]] as const) : [];
  });

  return Object.fromEntries([...requiredEntries, ...optionalEntries]);
}
