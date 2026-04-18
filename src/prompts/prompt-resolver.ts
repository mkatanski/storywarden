import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafePathSegment } from '../filesystem/path-segment.js';

function readIfPresent(filePath: string) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8').trim() : null;
}

export function resolvePromptBundle(input: {
  campaignDir: URL;
  locale: string;
  modulePromptsRoot: URL;
  defaultLocale: string;
  fragments: string[];
}) {
  const campaignDir = fileURLToPath(input.campaignDir);
  const modulePromptsRoot = fileURLToPath(input.modulePromptsRoot);
  const locale = assertSafePathSegment(input.locale, 'locale');

  return Object.fromEntries(
    input.fragments.map((fragment) => {
      const fileName = `${fragment}.md`;
      const value =
        readIfPresent(path.join(campaignDir, 'prompts', locale, fileName)) ??
        readIfPresent(path.join(modulePromptsRoot, locale, fileName)) ??
        readIfPresent(path.join(modulePromptsRoot, input.defaultLocale, fileName));

      if (!value) {
        throw new Error(`Missing prompt fragment: ${fragment}`);
      }

      return [fragment, value];
    })
  );
}
