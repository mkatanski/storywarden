import { toErrorMessage } from '@storywarden/shared/util';
import type { ModuleDiagnosticsSink } from '../../domain/module-diagnostics';
import { moduleRuleSchema } from '../../application/system-module.types';
import { resolveReadableModulePath } from './module-paths';
import type { LoadedRuleDocument } from './types';
import { parseYamlDocuments } from './yaml-documents';

/** Resolves and parses every `rules[]` file; a file may hold several rule documents. */
export function loadRuleDocuments(sink: ModuleDiagnosticsSink, rules: string[]) {
  const loadedRules: LoadedRuleDocument[] = [];

  for (const [index, relativePath] of rules.entries()) {
    const resolvedPath = resolveReadableModulePath(sink, relativePath, 'file', `rules[${index}]`);

    if (!resolvedPath) {
      continue;
    }

    try {
      for (const ruleDocument of parseYamlDocuments(resolvedPath)) {
        loadedRules.push({
          rule: moduleRuleSchema.parse(ruleDocument),
          relativePath
        });
      }
    } catch (error) {
      sink.fileError(
        'module_rule_invalid',
        `Invalid rule document at ${resolvedPath}: ${toErrorMessage(error)}`,
        relativePath
      );
    }
  }

  return loadedRules;
}
