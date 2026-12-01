import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import type { PromptBundle, PromptBundleRequest } from '../application/ports/prompt-bundles.port';

function readIfPresent(filePath: string) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8').trim() : null;
}

/**
 * Reads each fragment of `input` from the first of its three places that has it: the campaign's
 * override, the module's prompts in the locale, and the module's prompts in its default locale.
 * Both locales name a folder, so each must be a single safe path segment; the policy and the
 * module manifest check them with the shared locale rule first, and this guards the path itself.
 */
export function resolvePromptBundle(input: PromptBundleRequest): PromptBundle {
  const campaignDir = fileURLToPath(input.campaignDir);
  const modulePromptsRoot = fileURLToPath(input.modulePromptsRoot);
  const locale = assertSafePathSegment(input.locale, 'locale');
  const defaultLocale = assertSafePathSegment(input.defaultLocale, 'defaultLocale');

  const resolveFragment = (fragment: string) => {
    const fileName = `${fragment}.md`;

    return (
      readIfPresent(path.join(campaignDir, 'prompts', locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, defaultLocale, fileName))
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
