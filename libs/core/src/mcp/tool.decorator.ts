import type * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { invokeTool, type ToolContract } from './tool-contract';

/** What a registry is built with, for the process or the session it serves. */
export type ToolRegistryOptions = {
  /** Whether the caller records the turn in progress, so a tool may attach its effects to it. */
  readonly turnContextAvailable: boolean;
};

/** What `@Tool` declares about one tool method. */
export type ToolOptions<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  description: string;
  input: I;
  output: O;
  /**
   * Whether the registry lists the tool, asked with the registry's options when the registry is
   * built. Defaults to always available.
   */
  isAvailable?: (options: ToolRegistryOptions) => boolean;
  /**
   * Whether the tool changes nothing: it reads state, or computes its answer from its input alone.
   * It may log that it was called, as `lookup_rules` logs `rules_lookup`, but it changes no other
   * row and no file. Defaults to false, so a tool that does not say so counts as one that writes.
   * An external GM's read-only call opens no implicit turn, and MCP clients see `readOnlyHint`.
   */
  readOnly?: boolean;
};

/**
 * The method signature `@Tool` accepts: the parsed input of the input schema and the session of the
 * call, and a promise of the output of the output schema. A method may take fewer fields than the
 * schema parses, or fewer parameters: a tool that needs no session takes only its input.
 */
export type ToolMethod<I extends z.ZodObject, O extends z.ZodObject, This> = (
  this: This,
  input: z.output<I>,
  session: SessionContext
) => Promise<z.output<O>>;

/** One `@Tool` method of one instance: its contract and availability, and `invoke` bound to it. */
export type BoundTool = ToolContract & {
  isAvailable(options: ToolRegistryOptions): boolean;
  invoke(rawInput: unknown, session: SessionContext): Promise<Record<string, unknown>>;
};

/** Only `value`: `TypedPropertyDescriptor` also has `set`, which would make the check invariant. */
type ToolDescriptor<M> = { value?: M };

/** A decorator on a static method receives the constructor instead of the prototype. */
type InstancePrototype<T> = T extends abstract new (...args: never) => unknown ? never : T;

/** A `@Tool` method recorded on its class's prototype, which `toolsOf` binds to an instance. */
type ToolDefinition = (instance: object) => BoundTool;

const definitionsByPrototype = new WeakMap<object, ToolDefinition[]>();
const toolsByInstance = new WeakMap<object, readonly BoundTool[]>();

/**
 * Marks a method of a tool class as one deterministic tool. The decorator runs once, when the class
 * is defined, and records the method on the class's prototype; `toolsOf(instance)` binds the
 * recorded methods to the instance and lists them in the order they are declared. `invoke` runs
 * the tool's contract (`invokeTool`) and hands the method the session of the call.
 *
 * The types make the method match the schemas: it takes `z.output<typeof input>` and returns
 * `Promise<z.output<typeof output>>`, and TypeScript rejects the decorator on any other method.
 * They also reject a `static` method, which belongs to the class instead of each instance, so
 * `toolsOf(instance)` would never list it.
 */
export function Tool<I extends z.ZodObject, O extends z.ZodObject>(options: ToolOptions<I, O>) {
  return function <T extends object>(
    prototype: InstancePrototype<T>,
    _propertyKey: string | symbol,
    descriptor: ToolDescriptor<ToolMethod<I, O, T>>
  ): void {
    const method = descriptor.value;

    if (typeof method !== 'function') {
      throw new TypeError(`@Tool ${options.name} must decorate a method`);
    }

    /** Whether `instance` inherits from the decorated class, which makes it a `T`. */
    function isInstance(instance: object): instance is T {
      return Object.prototype.isPrototypeOf.call(prototype, instance);
    }

    const definitions = definitionsByPrototype.get(prototype) ?? [];

    definitions.push((instance) => {
      if (!isInstance(instance)) {
        throw new TypeError(`${options.name} is not a tool of this instance`);
      }

      return {
        name: options.name,
        description: options.description,
        input: options.input,
        output: options.output,
        readOnly: options.readOnly ?? false,
        isAvailable: (registryOptions) => options.isAvailable?.(registryOptions) ?? true,
        invoke: (rawInput, session) =>
          invokeTool(options, rawInput, (input) => method.call(instance, input, session))
      };
    });
    definitionsByPrototype.set(prototype, definitions);
  };
}

/**
 * The `@Tool` methods of a tool-class instance, bound to it, in declaration order; the methods of
 * a base class come before those of the class that extends it.
 */
export function toolsOf(instance: object): readonly BoundTool[] {
  const cached = toolsByInstance.get(instance);

  if (cached) {
    return cached;
  }

  const definitions: ToolDefinition[] = [];

  for (
    let prototype = Reflect.getPrototypeOf(instance);
    prototype !== null;
    prototype = Reflect.getPrototypeOf(prototype)
  ) {
    definitions.unshift(...(definitionsByPrototype.get(prototype) ?? []));
  }

  const tools = definitions.map((bindTo) => bindTo(instance));

  toolsByInstance.set(instance, tools);

  return tools;
}
