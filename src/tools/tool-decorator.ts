import type * as z from 'zod';
import { invokeTool, type ToolContract } from './tool-contract.js';

/** What `@Tool` declares about one tool method. */
export type ToolOptions<I extends z.ZodObject, O extends z.ZodObject, This extends object> = {
  name: string;
  description: string;
  input: I;
  output: O;
  /**
   * Whether the registry lists the tool, asked of the instance when the registry is built.
   * Defaults to always available. The predicate sits inside the class body, so it may read the
   * instance's private fields, such as a scope flag the constructor received.
   */
  isAvailable?: (instance: This) => boolean;
};

/**
 * The method signature `@Tool` accepts: the parsed input of the input schema, and a promise of the
 * output of the output schema. A method may take fewer fields than the schema parses, or no
 * parameter at all.
 */
export type ToolMethod<I extends z.ZodObject, O extends z.ZodObject, This> = (
  this: This,
  input: z.output<I>
) => Promise<z.output<O>>;

/** One `@Tool` method of one instance: its contract and availability, and `invoke` bound to it. */
export type BoundTool = ToolContract & {
  isAvailable(): boolean;
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

const toolsByInstance = new WeakMap<object, BoundTool[]>();

/**
 * Marks a method of a tool class as one deterministic tool. Each instance of the class registers
 * the method, bound to itself, when it is constructed; `toolsOf(instance)` lists them in the
 * order the methods are declared. `invoke` runs the same contract as `defineTool` (`invokeTool`).
 *
 * The types make the method match the schemas: it takes `z.output<typeof input>` and returns
 * `Promise<z.output<typeof output>>`, and TypeScript rejects the decorator on any other method.
 * They also reject a `static` method, whose initializer would register on the class instead of on
 * each instance, so `toolsOf(instance)` would never list it.
 */
export function Tool<I extends z.ZodObject, O extends z.ZodObject, This extends object = object>(
  options: ToolOptions<I, O, This>
) {
  return function <T extends This>(
    method: ToolMethod<I, O, T>,
    context: ClassMethodDecoratorContext<T, ToolMethod<I, O, T>> & { static: false }
  ): void {
    context.addInitializer(function (this: T) {
      const tools = toolsByInstance.get(this) ?? [];

      tools.push({
        name: options.name,
        description: options.description,
        input: options.input,
        output: options.output,
        isAvailable: () => options.isAvailable?.(this) ?? true,
        invoke: (rawInput) => invokeTool(options, rawInput, (input) => method.call(this, input))
      });
      toolsByInstance.set(this, tools);
    });
  };
}

/** The `@Tool` methods of a tool-class instance, bound to it, in declaration order. */
export function toolsOf(instance: object): readonly BoundTool[] {
  return toolsByInstance.get(instance) ?? [];
}
