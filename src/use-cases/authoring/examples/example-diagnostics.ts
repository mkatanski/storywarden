import path from 'node:path';
import { createModuleDiagnosticsSink, type ModuleDiagnostic } from '#domains/game-system/index.js';
import type { ExampleIdentity } from './types.js';

export function addExampleDiagnostic(
  diagnostics: ModuleDiagnostic[],
  identity: ExampleIdentity,
  fileName: string,
  message: string,
  fieldPath?: string
) {
  createModuleDiagnosticsSink(identity, diagnostics).error({
    code: 'module_example_invalid',
    message,
    file: path.posix.join('examples', fileName),
    path: fieldPath
  });
}
