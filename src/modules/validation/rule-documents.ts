import { toErrorMessage } from '../../core/error-message.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import { moduleRuleSchema } from '../types.js';
import { resolveReadableModulePath } from './module-paths.js';
import type { LoadedRuleDocument } from './types.js';
import { parseYamlDocuments } from './yaml-documents.js';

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
