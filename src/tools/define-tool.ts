import type * as z from 'zod';
import type { ToolContext } from './context.js';
import { invokeTool, type ToolContract } from './tool-contract.js';

export type ToolSpec<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  description: string;
  input: I;
  output: O;
  /** Defaults to always available. */
  isAvailable?: (ctx: ToolContext) => boolean;
  handler: (input: z.output<I>, ctx: ToolContext) => Promise<z.output<O>>;
};

/**
 * A tool defined with `defineTool`, with its generics erased so tools of different shapes fit in
 * one table. Areas that are not tool classes yet still define their tools this way.
 */
export type DefinedTool = ToolContract & {
  isAvailable(ctx: ToolContext): boolean;
  invoke(rawInput: unknown, ctx: ToolContext): Promise<Record<string, unknown>>;
};

const definedTools = new WeakSet<object>();

/** Whether `entry` was made by `defineTool`, rather than being a tool-class instance. */
export function isDefinedTool(entry: object): entry is DefinedTool {
  return definedTools.has(entry);
}

/**
 * `invoke` runs the tool's contract (`invokeTool`): it parses the input, calls the handler with
 * the context, and validates the result against the output schema.
 */
export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(
  spec: ToolSpec<I, O>
): DefinedTool {
  const tool: DefinedTool = {
    name: spec.name,
    description: spec.description,
    input: spec.input,
    output: spec.output,
    isAvailable: (ctx) => spec.isAvailable?.(ctx) ?? true,
    invoke: (rawInput, ctx) => invokeTool(spec, rawInput, (input) => spec.handler(input, ctx))
  };

  definedTools.add(tool);

  return tool;
}
