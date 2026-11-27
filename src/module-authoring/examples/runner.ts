import { toErrorMessage } from '#shared/error-message.js';
import type { LoadedSystemModule } from '#system-modules/types.js';
import { loadModuleExamples } from '#system-modules/examples/loading.js';
import { executeExample } from './run-handlers.js';
import { closeExampleDatabase, createExampleRuntime, type ExampleRuntime } from './runtime.js';
import type { ModuleExample } from '#system-modules/examples/schemas.js';
import type { ModuleExampleRunResult } from '#system-modules/examples/types.js';

function matchesExpectedFields(actual: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== 'object') {
    return Object.is(actual, expected);
  }

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      return false;
    }

    return expected.every((expectedItem, index) =>
      matchesExpectedFields(actual[index], expectedItem)
    );
  }

  if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) {
    return false;
  }

  return Object.entries(expected).every(([key, value]) =>
    matchesExpectedFields((actual as Record<string, unknown>)[key], value)
  );
}

async function runSingleExample(
  system: LoadedSystemModule,
  example: ModuleExample
): Promise<ModuleExampleRunResult> {
  let runtime: ExampleRuntime | undefined;

  try {
    runtime = createExampleRuntime(system, example.characters);

    // Await before `finally` closes the database: cadence examples resolve asynchronously.
    const actual = await executeExample(runtime, example);

    return {
      id: example.id,
      kind: example.kind,
      ok: matchesExpectedFields(actual, example.expect),
      expected: example.expect,
      actual
    };
  } finally {
    closeExampleDatabase(runtime?.db);
  }
}

export async function runModuleExamples(
  system: LoadedSystemModule,
  examplesDir: string,
  examples = loadModuleExamples(examplesDir)
) {
  const results: ModuleExampleRunResult[] = [];

  for (const example of examples) {
    try {
      results.push(await runSingleExample(system, example));
    } catch (error) {
      results.push({
        id: example.id,
        kind: example.kind,
        ok: false,
        expected: example.expect,
        actual: {
          error: {
            message: toErrorMessage(error)
          }
        }
      });
    }
  }

  return results;
}
