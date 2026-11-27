import type * as z from 'zod';
import type { ToolContext } from './context.js';
import { formatParseError } from './parse-error-message.js';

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

function outputValidationError(toolName: string, detail: string) {
  return new Error(
    `Output validation error: Invalid structured content for tool ${toolName}: ${detail}`
  );
}

/**
 * Narrows a value read from loosely typed storage (for example a repository row whose enum
 * columns are typed `string`) to a tool's output type. It fails with the same message as the
 * output validation in `invoke`.
 */
export function assertToolOutput<S extends z.ZodType>(
  toolName: string,
  schema: S,
  value: unknown
): asserts value is z.output<S> {
  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    throw outputValidationError(toolName, formatParseError(parsed.error));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `invoke` is the whole contract of a tool: it parses the input, calls the handler, and validates
 * the result against the output schema, so every caller of the registry gets the same value and
 * the same error texts. The texts match what the MCP SDK reports for the same failures.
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
          `Input validation error: Invalid arguments for tool ${spec.name}: ${formatParseError(parsedInput.error)}`
        );
      }

      const result = await spec.handler(parsedInput.data, ctx);
      const parsedOutput = spec.output.safeParse(result);

      if (!parsedOutput.success) {
        throw outputValidationError(spec.name, formatParseError(parsedOutput.error));
      }

      if (!isRecord(result)) {
        throw outputValidationError(spec.name, 'expected an object');
      }

      return result;
    }
  };
}
