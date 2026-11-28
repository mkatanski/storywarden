import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BuiltInAdvancementProviders,
  checkInstalledModules,
  FileSystemModuleInspector,
  createModuleDiagnostic,
  formatModuleDiagnostics,
  parseModuleTarget
} from '@storywarden/game-systems';
import { promiseTry, toErrorMessage } from '@storywarden/shared/util';

// The bundle, `apps/module-check/dist/main.js`, sits three folders below the workspace root, as
// this file does in the source tree.
const SYSTEMS_ROOT = new URL('../../../systems/', import.meta.url);

export function main(argv = process.argv.slice(2)) {
  return promiseTry(() => {
    const targetArg = argv.find((argument) => argument !== '--');
    let target;

    if (targetArg) {
      try {
        target = parseModuleTarget(targetArg);
      } catch (error) {
        const message = toErrorMessage(error);
        console.error(
          formatModuleDiagnostics([
            createModuleDiagnostic({
              code: 'module_target_invalid',
              message,
              path: 'module-target'
            })
          ])
        );
        process.exitCode = 1;
        return;
      }
    }

    // module-check runs without an application context, so it builds the providers it uses itself.
    const result = checkInstalledModules({
      systemsRoot: SYSTEMS_ROOT,
      target,
      inspector: new FileSystemModuleInspector(),
      advancementProviders: new BuiltInAdvancementProviders().registry
    });

    if (result.hasErrors) {
      console.error(formatModuleDiagnostics(result.diagnostics));
      process.exitCode = 1;
      return;
    }

    if (result.modules.length === 0) {
      console.log('OK');
      return;
    }

    console.log(
      `OK ${result.modules.map((module) => `${module.id}@${module.version}`).join(', ')}`
    );
  });
}

const entrypoint = process.argv[1];

if (entrypoint && import.meta.url === pathToFileURL(path.resolve(entrypoint)).href) {
  void main().catch((error: unknown) => {
    const message = toErrorMessage(error);

    console.error(message);
    process.exitCode = 1;
  });
}
