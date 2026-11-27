import type { ExampleRuntime } from './runtime.js';
import type { ModuleExample } from '#system-modules/examples/schemas.js';
import type {
  ExampleKind,
  ExampleOfKind,
  ModuleExampleRunResult
} from '#system-modules/examples/types.js';

type ExampleActual = ModuleExampleRunResult['actual'];

/** Executes one example request against the example runtime and returns what the services produced. */
type ExampleRunHandler<K extends ExampleKind> = (
  runtime: ExampleRuntime,
  example: ExampleOfKind<K>
) => ExampleActual | Promise<ExampleActual>;

function asRecord(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function runCharacterExample(runtime: ExampleRuntime, example: ExampleOfKind<'character'>) {
  return runtime.characterSchemaValidator.validate(example.request.sheet);
}

function runResolutionExample(runtime: ExampleRuntime, example: ExampleOfKind<'resolution'>) {
  const method = example.request.method;
  const payload = asRecord(example.request.payload);

  return method === 'check'
    ? runtime.resolutionService.resolveCheck(payload as never)
    : method === 'save'
      ? runtime.resolutionService.resolveSave(payload as never)
      : method === 'attack'
        ? runtime.resolutionService.resolveAttack(payload as never)
        : runtime.resolutionService.resolveContest(payload as never);
}

function runResourceExample(runtime: ExampleRuntime, example: ExampleOfKind<'resource'>) {
  const payload = asRecord(example.request.payload);
  const method = example.request.method;

  return method === 'spend'
    ? runtime.resourceService.spendResource({
        subject: { kind: 'character', id: String(payload.characterId) },
        resourceId: String(payload.resourceId),
        amount: Number(payload.amount),
        reasonCode: String(payload.reasonCode)
      })
    : method === 'restore'
      ? runtime.resourceService.restoreResource({
          subject: { kind: 'character', id: String(payload.characterId) },
          resourceId: String(payload.resourceId),
          amount: Number(payload.amount),
          reasonCode: String(payload.reasonCode)
        })
      : runtime.resourceService.setResourceValue({
          subject: { kind: 'character', id: String(payload.characterId) },
          resourceId: String(payload.resourceId),
          value: Number(payload.value),
          reasonCode: String(payload.reasonCode)
        });
}

function runEffectExample(runtime: ExampleRuntime, example: ExampleOfKind<'effect'>) {
  const payload = asRecord(example.request.payload);
  const method = example.request.method;

  return method === 'remove'
    ? runtime.effectService.removeEffect({
        effectStateId: String(payload.effectStateId),
        reasonCode: String(payload.reasonCode)
      })
    : runtime.effectService.applyEffect({
        subject: { kind: 'character', id: String(payload.characterId) },
        effectId: String(payload.effectId),
        reasonCode: String(payload.reasonCode),
        state: asRecord(payload.state)
      });
}

function runRecoveryExample(runtime: ExampleRuntime, example: ExampleOfKind<'recovery'>) {
  const payload = asRecord(example.request.payload);

  return runtime.recoveryService.applyRecovery({
    subject: { kind: 'character', id: String(payload.characterId) },
    recoveryId: String(payload.recoveryId),
    context: payload.context,
    reasonCode: String(payload.reasonCode)
  });
}

function runCadenceExample(runtime: ExampleRuntime, example: ExampleOfKind<'cadence'>) {
  return runtime.cadenceService.execute(example.request.command);
}

const exampleRunHandlers: { [K in ExampleKind]: ExampleRunHandler<K> } = {
  character: runCharacterExample,
  resolution: runResolutionExample,
  resource: runResourceExample,
  effect: runEffectExample,
  recovery: runRecoveryExample,
  cadence: runCadenceExample
};

function runExampleOfKind<K extends ExampleKind>(
  runtime: ExampleRuntime,
  kind: K,
  example: ExampleOfKind<K>
) {
  return exampleRunHandlers[kind](runtime, example);
}

/** Schema-checked examples always have a handler; this only guards hand-built input. */
function hasRunHandler(example: ModuleExample): example is ModuleExample {
  return Object.hasOwn(exampleRunHandlers, example.kind);
}

export function executeExample(runtime: ExampleRuntime, example: ModuleExample) {
  if (!hasRunHandler(example)) {
    const unsupported: never = example;
    throw new Error(`Unsupported example kind: ${String(unsupported)}`);
  }

  return runExampleOfKind(runtime, example.kind, example);
}
