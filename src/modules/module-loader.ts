import type { LoadedSystemModule } from './types.js';
import { formatModuleDiagnostics, hasModuleErrors } from './diagnostics.js';
import { inspectSystemModule } from './validation.js';

export function loadSystemModule(root: URL): LoadedSystemModule {
  const inspection = inspectSystemModule(root);

  if (hasModuleErrors(inspection.diagnostics) || !inspection.module) {
    throw new Error(
      inspection.diagnostics.length > 0
        ? formatModuleDiagnostics(inspection.diagnostics)
        : 'Module validation failed without diagnostics'
    );
  }

  return inspection.module;
}
