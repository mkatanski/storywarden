import { loadModuleExampleEntries } from '../application/authoring/examples/loading';
import type { ModuleExample } from '../application/authoring/examples/schemas';

/** The examples in `examplesDir` that parse; the ones that do not are left out. */
export function loadModuleExamples(examplesDir: string): ModuleExample[] {
  return loadModuleExampleEntries(examplesDir).flatMap((entry) => (entry.ok ? [entry.value] : []));
}
