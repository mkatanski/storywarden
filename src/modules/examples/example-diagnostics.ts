import path from 'node:path';
import type { ModuleDiagnostic } from '../diagnostics.js';
import { createModuleDiagnosticsSink } from '../diagnostics.js';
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
