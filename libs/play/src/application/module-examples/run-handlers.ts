import { combatCommandFor } from '@storywarden/combat';
import {
  ApplyEffectCommand,
  ApplyRecoveryCommand,
  RemoveEffectCommand,
  RestoreResourceCommand,
  SetResourceValueCommand,
  SpendResourceCommand
} from '@storywarden/characters';
import {
  ResolveAttackCommand,
  ResolveCheckCommand,
  ResolveContestCommand,
  ResolveSaveCommand
} from '@storywarden/checks';
import { resolutionRequestOf } from './example-dice-seeds';
import type { ExampleRuntime } from './runtime';
import type {
  ModuleExample,
  ExampleKind,
  ExampleOfKind,
  ModuleExampleRunResult
} from '@storywarden/game-systems';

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
  // The example's seeds went to the context's seed source; the request carries none.
  const payload = resolutionRequestOf(example.request.payload);

  const { commandBus, session } = runtime;

  return method === 'check'
    ? commandBus.execute(new ResolveCheckCommand(session, payload as never))
    : method === 'save'
      ? commandBus.execute(new ResolveSaveCommand(session, payload as never))
      : method === 'attack'
        ? commandBus.execute(new ResolveAttackCommand(session, payload as never))
        : commandBus.execute(new ResolveContestCommand(session, payload as never));
}

function runResourceExample(runtime: ExampleRuntime, example: ExampleOfKind<'resource'>) {
  const payload = asRecord(example.request.payload);
  const method = example.request.method;
  const { commandBus, session } = runtime;
  const subject = { kind: 'character' as const, id: String(payload.characterId) };

  return method === 'spend'
    ? commandBus.execute(
        new SpendResourceCommand(session, {
          subject,
          resourceId: String(payload.resourceId),
          amount: Number(payload.amount),
          reasonCode: String(payload.reasonCode)
        })
      )
    : method === 'restore'
      ? commandBus.execute(
          new RestoreResourceCommand(session, {
            subject,
            resourceId: String(payload.resourceId),
            amount: Number(payload.amount),
            reasonCode: String(payload.reasonCode)
          })
        )
      : commandBus.execute(
          new SetResourceValueCommand(session, {
            subject,
            resourceId: String(payload.resourceId),
            value: Number(payload.value),
            reasonCode: String(payload.reasonCode)
          })
        );
}

function runEffectExample(runtime: ExampleRuntime, example: ExampleOfKind<'effect'>) {
  const payload = asRecord(example.request.payload);
  const method = example.request.method;
  const { commandBus, session } = runtime;

  return method === 'remove'
    ? commandBus.execute(
        new RemoveEffectCommand(session, {
          effectStateId: String(payload.effectStateId),
          reasonCode: String(payload.reasonCode)
        })
      )
    : commandBus.execute(
        new ApplyEffectCommand(session, {
          subject: { kind: 'character', id: String(payload.characterId) },
          effectId: String(payload.effectId),
          reasonCode: String(payload.reasonCode),
          state: asRecord(payload.state)
        })
      );
}

function runRecoveryExample(runtime: ExampleRuntime, example: ExampleOfKind<'recovery'>) {
  const payload = asRecord(example.request.payload);

  return runtime.commandBus.execute(
    new ApplyRecoveryCommand(runtime.session, {
      subject: { kind: 'character', id: String(payload.characterId) },
      recoveryId: String(payload.recoveryId),
      context: payload.context,
      reasonCode: String(payload.reasonCode)
    })
  );
}

function runCadenceExample(runtime: ExampleRuntime, example: ExampleOfKind<'cadence'>) {
  return runtime.commandBus.execute(combatCommandFor(runtime.session, example.request.command));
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
