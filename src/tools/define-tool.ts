import { getParseErrorMessage } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type * as z from 'zod';
import type { ToolContext } from './context.js';

export type ToolSpec<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  description: string;
  input: I;
  output: O;
  /** Defaults to always available. */
  isAvailable?: (ctx: ToolContext) => boolean;
  handler: (input: z.output<I>, ctx: ToolContext) => Promise<z.output<O>>;
};

/** A tool with its generics erased, so tools of different shapes fit in one table. */
export type Tool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  isAvailable(ctx: ToolContext): boolean;
  invoke(rawInput: unknown, ctx: ToolContext): Promise<Record<string, unknown>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `invoke` parses the input, calls the handler, and validates its result the way the MCP SDK
 * does, so in-process callers get the same value and the same errors as MCP callers.
 */
export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(
  spec: ToolSpec<I, O>
): Tool {
  return {
    name: spec.name,
    description: spec.description,
    input: spec.input,
    output: spec.output,
    isAvailable: (ctx) => spec.isAvailable?.(ctx) ?? true,
    async invoke(rawInput, ctx) {
      const parsedInput = spec.input.safeParse(rawInput);

      if (!parsedInput.success) {
        throw new Error(
          `Input validation error: Invalid arguments for tool ${spec.name}: ${getParseErrorMessage(parsedInput.error)}`
        );
      }

      const result = await spec.handler(parsedInput.data, ctx);
      const parsedOutput = spec.output.safeParse(result);

      if (!parsedOutput.success) {
        throw new Error(
          `Output validation error: Invalid structured content for tool ${spec.name}: ${getParseErrorMessage(parsedOutput.error)}`
        );
      }

      if (!isRecord(result)) {
        throw new Error(
          `Output validation error: Invalid structured content for tool ${spec.name}: expected an object`
        );
      }

      return result;
    }
  };
}
