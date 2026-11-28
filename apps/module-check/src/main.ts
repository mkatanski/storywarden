import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
// `@nestjs/common` marks this class as public API but exports it from its index only as a type, so
// it comes from its own module, which the package's `exports` map serves.
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface';
import { NestFactory } from '@nestjs/core';
import { QueryBus } from '@nestjs/cqrs';
import {
  CheckModulesQuery,
  createModuleDiagnostic,
  formatModuleDiagnostics,
  parseModuleTarget,
  type ModuleCheckRun,
  type ModuleTarget
} from '@storywarden/game-systems';
import { toErrorMessage } from '@storywarden/shared/util';
import { ModuleCheckModule } from './module-check.module';

// The bundle, `apps/module-check/dist/main.js`, sits three folders below the workspace root, as
// this file does in the source tree.
const SYSTEMS_ROOT = fileURLToPath(new URL('../../../systems/', import.meta.url));

/**
 * The module to check, from the one optional argument `<system-id>[@<version>]`; without one,
 * every installed module. An argument after `--` counts too. module-check takes no option, and
 * says so in its own words: `parseArgs`'s strict message would suggest passing the option after
 * `--`, which no module id can match.
 */
function readTarget(argv: string[]): ModuleTarget | undefined {
  const { positionals, tokens } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: false,
    tokens: true
  });
  const option = tokens.find((token) => token.kind === 'option');

  if (option) {
    throw new Error(
      `Unknown option '${option.rawName}'. module-check takes one optional argument, <system-id>[@<version>].`
    );
  }

  const targetArg = positionals.at(0);

  return targetArg ? parseModuleTarget(targetArg) : undefined;
}

/**
 * Nest logs nothing, because the check's report is the CLI's only output, and a failed bootstrap
 * rejects instead of ending the process, so the entry point reports it.
 */
function contextOptions(): NestApplicationContextOptions {
  const options = new NestApplicationContextOptions();
  options.logger = false;
  options.abortOnError = false;
  return options;
}

function report(result: ModuleCheckRun) {
  if (result.hasErrors) {
    console.error(formatModuleDiagnostics(result.diagnostics));
    process.exitCode = 1;
    return;
  }

  if (result.modules.length === 0) {
    console.log('OK');
    return;
  }

  console.log(`OK ${result.modules.map((module) => `${module.id}@${module.version}`).join(', ')}`);
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  let target: ModuleTarget | undefined;

  try {
    target = readTarget(argv);
  } catch (error) {
    console.error(
      formatModuleDiagnostics([
        createModuleDiagnostic({
          code: 'module_target_invalid',
          message: toErrorMessage(error),
          path: 'module-target'
        })
      ])
    );
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(
    ModuleCheckModule.forRoot({ systemsRoot: SYSTEMS_ROOT }),
    contextOptions()
  );

  // No shutdown hooks: the check waits on no I/O, so no signal handler could run before it ends,
  // and the context holds no resource that a signal would leave open.
  try {
    report(await app.get(QueryBus).execute(new CheckModulesQuery(target)));
  } finally {
    await app.close();
  }
}

const entrypoint = process.argv[1];

if (entrypoint && import.meta.url === pathToFileURL(path.resolve(entrypoint)).href) {
  void main().catch((error: unknown) => {
    const message = toErrorMessage(error);

    console.error(message);
    process.exitCode = 1;
  });
}
