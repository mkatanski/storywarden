import { toErrorMessage } from '@storywarden/shared/util';
import type { SystemModulePin } from '@storywarden/shared/domain';
import type { ModuleExample, ModuleExampleRunResult } from '@storywarden/game-systems';
import { executeExample } from './run-handlers';
import { createExampleRuntime, type OpenExampleContext, type ExampleRuntime } from './runtime';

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
  pin: SystemModulePin,
  example: ModuleExample,
  openContext: OpenExampleContext
): Promise<ModuleExampleRunResult> {
  let runtime: ExampleRuntime | undefined;

  try {
    runtime = await createExampleRuntime(pin, example.characters, openContext);

    // Await before `finally` closes the runtime: `cadence` and `resolution` examples resolve
    // asynchronously.
    const actual = await executeExample(runtime, example);

    return {
      id: example.id,
      kind: example.kind,
      ok: matchesExpectedFields(actual, example.expect),
      expected: example.expect,
      actual
    };
  } finally {
    await runtime?.close();
  }
}

/**
 * Runs each example against a fresh runtime of the module of `pin`, loaded against the built-in
 * advancement providers. Each runtime is an application context `openContext` creates; specs take
 * `inMemoryPlayContexts(systemsRoot)` from play's `testing/`, with the systems root from
 * `@storywarden/game-systems/testing`.
 */
export async function runModuleExamples(
  pin: SystemModulePin,
  examples: ModuleExample[],
  openContext: OpenExampleContext
) {
  const results: ModuleExampleRunResult[] = [];

  for (const example of examples) {
    try {
      results.push(await runSingleExample(pin, example, openContext));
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
