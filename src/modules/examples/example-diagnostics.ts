import path from 'node:path';
import type { ModuleDiagnostic } from '../diagnostics.js';
import { createModuleDiagnostic } from '../diagnostics.js';
import type { ExampleIdentity } from './types.js';

export function addExampleDiagnostic(
  diagnostics: ModuleDiagnostic[],
  identity: ExampleIdentity,
  fileName: string,
  message: string,
  fieldPath?: string
) {
  diagnostics.push(
    createModuleDiagnostic({
      code: 'module_example_invalid',
      message,
      rootDir: identity.rootDir,
      moduleId: identity.moduleId,
      moduleVersion: identity.moduleVersion,
      file: path.posix.join('examples', fileName),
      path: fieldPath
    })
  );
}
