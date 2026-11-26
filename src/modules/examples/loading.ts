import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { z } from 'zod';
import { toErrorMessage } from '../../core/error-message.js';
import { moduleExampleSchema, type ModuleExample } from './schemas.js';
import type { ModuleExampleEntry } from './types.js';

function formatZodIssues(issues: z.core.$ZodIssue[]) {
  return issues
    .map((issue) => {
      const pathLabel = issue.path.length > 0 ? issue.path.join('.') : '/';
      return `${pathLabel} ${issue.message}`;
    })
    .join('; ');
}

function isYamlFile(fileName: string) {
  return /\.ya?ml$/i.test(fileName);
}

function readExampleDocument(filePath: string): unknown {
  return YAML.parse(fs.readFileSync(filePath, 'utf8'));
}

function exampleCharacterIdIssues(example: ModuleExample): z.core.$ZodIssue[] {
  const seen = new Set<string>();
  const issues: z.core.$ZodIssue[] = [];

  example.characters.forEach((character, index) => {
    if (seen.has(character.id)) {
      issues.push({
        code: 'custom',
        path: ['characters', index, 'id'],
        message: `Duplicate example character id "${character.id}"`
      });
      return;
    }

    seen.add(character.id);
  });

  return issues;
}

function safeParseExampleFile(filePath: string) {
  try {
    const parsed = readExampleDocument(filePath);
    const result = moduleExampleSchema.safeParse(parsed);

    if (!result.success) {
      return {
        ok: false as const,
        kind: 'schema' as const,
        issues: result.error.issues
      };
    }

    const characterIdIssues = exampleCharacterIdIssues(result.data);

    if (characterIdIssues.length > 0) {
      return {
        ok: false as const,
        kind: 'schema' as const,
        issues: characterIdIssues
      };
    }

    return {
      ok: true as const,
      value: result.data
    };
  } catch (error) {
    return {
      ok: false as const,
      kind: 'yaml' as const,
      error
    };
  }
}

export function loadModuleExampleEntries(examplesDir: string): ModuleExampleEntry[] {
  if (!fs.existsSync(examplesDir)) {
    return [];
  }

  return fs
    .readdirSync(examplesDir)
    .filter(isYamlFile)
    .sort((left, right) => left.localeCompare(right))
    .map((fileName) => {
      const filePath = path.join(examplesDir, fileName);
      const parsed = safeParseExampleFile(filePath);

      if (parsed.ok) {
        return {
          fileName,
          ok: true,
          value: parsed.value
        } as const;
      }

      return {
        fileName,
        ok: false,
        kind: parsed.kind,
        errorMessage:
          parsed.kind === 'schema'
            ? `Invalid example document at ${filePath}: ${formatZodIssues(parsed.issues)}`
            : `Invalid example YAML at ${filePath}: ${toErrorMessage(parsed.error)}`
      } as const;
    });
}

export function loadModuleExamples(examplesDir: string): ModuleExample[] {
  return loadModuleExampleEntries(examplesDir).flatMap((entry) => (entry.ok ? [entry.value] : []));
}
