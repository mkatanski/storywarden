import { toErrorMessage } from '@storywarden/shared/util';
import type { AdvancementDerivedStateProviderRegistry } from '@storywarden/characters';
import {
  type LoadedSystemModule,
  builtInAdvancementProviders,
  loadModuleExamples,
  type ModuleExample,
  type ModuleExampleRunResult
} from '@storywarden/game-systems';
import { executeExample } from './run-handlers';
import { closeExampleDatabase, createExampleRuntime, type ExampleRuntime } from './runtime';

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
  example: ModuleExample,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): Promise<ModuleExampleRunResult> {
  let runtime: ExampleRuntime | undefined;

  try {
    runtime = createExampleRuntime(system, example.characters, advancementProviders);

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

/**
 * Runs each example against a fresh in-memory runtime of `system`. `advancementProviders` should
 * be the registry `system` was loaded against; it defaults to the built-in one.
 */
export async function runModuleExamples(
  system: LoadedSystemModule,
  examplesDir: string,
  examples = loadModuleExamples(examplesDir),
  advancementProviders: AdvancementDerivedStateProviderRegistry = builtInAdvancementProviders
) {
  const results: ModuleExampleRunResult[] = [];

  for (const example of examples) {
    try {
      results.push(await runSingleExample(system, example, advancementProviders));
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
