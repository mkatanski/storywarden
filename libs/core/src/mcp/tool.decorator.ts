import type * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { invokeTool, type ToolContract } from './tool-contract';

/** What a registry is built with, for the process or the session it serves. */
export type ToolRegistryOptions = {
  /** Whether the caller records the turn in progress, so a tool may attach its effects to it. */
  readonly turnContextAvailable: boolean;
};

/**
 * What a tool declares about its effect: read-only, or a write that may be destructive. The two
 * exclude each other, as MCP's `destructiveHint` means something only when `readOnlyHint` is false.
 */
type ToolEffect =
  | {
      /**
       * The tool changes nothing: it reads state, or computes its answer from its input alone. It
       * may log that it was called, as `lookup_rules` logs `rules_lookup`, but it changes no other
       * row and no file. Left out, the tool counts as one that writes. A GM's read-only call, the
       * internal GM's or an external GM's, opens no implicit turn, and MCP clients see
       * `readOnlyHint`.
       */
      readOnly: true;
      destructive?: never;
    }
  | {
      readOnly?: false;
      /**
       * The tool's write is one a client should have the player approve: it can undo a choice the
       * owner made, such as a change of the campaign policy. MCP clients see an explicit
       * `destructiveHint: true`. Defaults to false, which leaves the annotation out. That does not
       * mark the tool as not destructive: MCP's own default for a tool that writes is
       * `destructiveHint: true`, so the explicit hint matters to clients that act only on an
       * explicit flag.
       */
      destructive?: boolean;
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
   * Whether one result of the tool is hidden from the players, such as the result of a hidden
   * roll. The MCP server marks the text of such a result for the model only
   * (`annotations.audience`), which a client may use to keep it from the player. Defaults to
   * never.
   */
  hidesResult?: (output: z.output<O>) => boolean;
} & ToolEffect;

/**
 * The method signature a tool decorator accepts: the parsed input of the input schema and the
 * context of the call, `C`, the context of the decorator's kind, and a promise of the output of the
 * output schema. A method may take fewer fields than the schema parses, or fewer parameters: a
 * tool that needs no context takes only its input.
 */
export type ToolMethod<I extends z.ZodObject, O extends z.ZodObject, This, C> = (
  this: This,
  input: z.output<I>,
  context: C
) => Promise<z.output<O>>;

/**
 * One tool method of one instance: its contract and availability, and `invoke` bound to it, which
 * hands the method the context of the call.
 *
 * `invoke` is a function-typed property, not a method: TypeScript checks a method's parameters
 * both ways, so a kind of tool could be widened to a broader context than its tools take
 * (`const kind: ToolKind<CampaignContext> = SESSION_TOOLS`), and a caller could then hand a session
 * tool a context with no session. A property's parameters are checked strictly, which refuses it.
 */
export type BoundTool<C> = ToolContract & {
  isAvailable(options: ToolRegistryOptions): boolean;
  readonly invoke: (rawInput: unknown, context: C) => Promise<Record<string, unknown>>;
};

/** Only `value`: `TypedPropertyDescriptor` also has `set`, which would make the check invariant. */
type ToolDescriptor<M> = { value?: M };

/** A decorator on a static method receives the constructor instead of the prototype. */
type InstancePrototype<T> = T extends abstract new (...args: never) => unknown ? never : T;

/** A tool method recorded on its class's prototype, which `toolsOf` binds to an instance. */
type ToolDefinition<C> = (instance: object) => BoundTool<C>;

/**
 * A kind of tool: the context every tool of the kind takes, and the tool methods its decorator
 * recorded, by class prototype. Each kind keeps its own records, so a registry of one kind lists
 * only that kind's tools, and a class whose tools are of another kind is no provider of it. The
 * contexts' tools are `SESSION_TOOLS`, which take the session of the call (`@Tool`); play's tools
 * for an MCP client are a kind of their own, which take the client connection.
 */
export class ToolKind<C> {
  private readonly definitionsByPrototype = new WeakMap<object, ToolDefinition<C>[]>();
  private readonly toolsByInstance = new WeakMap<object, readonly BoundTool<C>[]>();

  /** `decoratorName` names the kind's decorator in its errors, as `Tool` for `@Tool`. */
  constructor(readonly decoratorName: string) {}

  /** Records one tool method of the class whose prototype is `prototype`. */
  record(prototype: object, definition: ToolDefinition<C>): void {
    const definitions = this.definitionsByPrototype.get(prototype) ?? [];

    definitions.push(definition);
    this.definitionsByPrototype.set(prototype, definitions);
  }

  /**
   * The tool methods of this kind of a tool-class instance, bound to it, in declaration order; the
   * methods of a base class come before those of the class that extends it.
   */
  toolsOf(instance: object): readonly BoundTool<C>[] {
    const cached = this.toolsByInstance.get(instance);

    if (cached) {
      return cached;
    }

    const definitions: ToolDefinition<C>[] = [];

    for (
      let prototype = Reflect.getPrototypeOf(instance);
      prototype !== null;
      prototype = Reflect.getPrototypeOf(prototype)
    ) {
      definitions.unshift(...(this.definitionsByPrototype.get(prototype) ?? []));
    }

    const tools = definitions.map((bindTo) => bindTo(instance));

    this.toolsByInstance.set(instance, tools);

    return tools;
  }
}

/**
 * The decorator of one kind of tool, which marks a method of a tool class as one deterministic tool
 * of `kind`. The decorator runs once, when the class is defined, and records the method on the
 * class's prototype; `kind.toolsOf(instance)` binds the recorded methods to the instance and lists
 * them in the order they are declared. `invoke` runs the tool's contract (`invokeTool`) and hands
 * the method the context of the call.
 *
 * The types make the method match the schemas and the kind: it takes `z.output<typeof input>` and
 * the kind's context `C` (or fewer parameters) and returns `Promise<z.output<typeof output>>`, and
 * TypeScript rejects the decorator on any other method (TS1241). They also reject a `static`
 * method, which belongs to the class instead of each instance, so `toolsOf(instance)` would never
 * list it.
 */
export function toolDecorator<C>(kind: ToolKind<C>) {
  return function <I extends z.ZodObject, O extends z.ZodObject>(options: ToolOptions<I, O>) {
    return function <T extends object>(
      prototype: InstancePrototype<T>,
      _propertyKey: string | symbol,
      descriptor: ToolDescriptor<ToolMethod<I, O, T, C>>
    ): void {
      const method = descriptor.value;

      if (typeof method !== 'function') {
        throw new TypeError(`@${kind.decoratorName} ${options.name} must decorate a method`);
      }

      /** Whether `instance` inherits from the decorated class, which makes it a `T`. */
      function isInstance(instance: object): instance is T {
        return Object.prototype.isPrototypeOf.call(prototype, instance);
      }

      kind.record(prototype, (instance) => {
        if (!isInstance(instance)) {
          throw new TypeError(`${options.name} is not a tool of this instance`);
        }

        return {
          name: options.name,
          description: options.description,
          input: options.input,
          output: options.output,
          readOnly: options.readOnly ?? false,
          destructive: options.destructive ?? false,
          hidesResult: (result) => options.hidesResult?.(options.output.parse(result)) ?? false,
          isAvailable: (registryOptions) => options.isAvailable?.(registryOptions) ?? true,
          invoke: (rawInput, context) =>
            invokeTool(options, rawInput, (input) => method.call(instance, input, context))
        };
      });
    };
  };
}

/** The contexts' tools, which take the session of each call. */
export const SESSION_TOOLS = new ToolKind<SessionContext>('Tool');

/**
 * Marks a method of a context's tool class as one deterministic tool, which takes the parsed input
 * and the `SessionContext` of the call (`toolDecorator`).
 */
export const Tool = toolDecorator(SESSION_TOOLS);
