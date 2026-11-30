import type * as z from 'zod';
import { formatParseError } from './parse-error-message';

/**
 * What a tool shows its callers: its name, its description, its zod input and output schemas,
 * whether it is read-only (`ToolOptions.readOnly`), whether its write is destructive
 * (`ToolOptions.destructive`), and whether one of its results is hidden from the players
 * (`ToolOptions.hidesResult`, asked with a result its output schema accepted).
 */
export type ToolContract = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  readonly readOnly: boolean;
  readonly destructive: boolean;
  readonly hidesResult: (result: Record<string, unknown>) => boolean;
};

/** The parts of one tool's contract that `invokeTool` checks against. */
export type ToolSchemas<I extends z.ZodObject, O extends z.ZodObject> = {
  readonly name: string;
  readonly input: I;
  readonly output: O;
};

function outputValidationError(toolName: string, detail: string) {
  return new Error(
    `Output validation error: Invalid structured content for tool ${toolName}: ${detail}`
  );
}

/**
 * Narrows a value read from loosely typed storage (for example a repository row whose enum
 * columns are typed `string`) to a tool's output type. It fails with the same message as the
 * output validation in `invokeTool`.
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
 * The whole contract of a tool call, which every `@Tool` method runs: parse the input, call the
 * method, and validate its result against the output schema, so every caller of the registry gets
 * the same value and the same error texts. The texts match what the MCP SDK reports for the same
 * failures.
 */
export async function invokeTool<I extends z.ZodObject, O extends z.ZodObject>(
  tool: ToolSchemas<I, O>,
  rawInput: unknown,
  handler: (input: z.output<I>) => Promise<z.output<O>>
): Promise<Record<string, unknown>> {
  const parsedInput = tool.input.safeParse(rawInput);

  if (!parsedInput.success) {
    throw new Error(
      `Input validation error: Invalid arguments for tool ${tool.name}: ${formatParseError(parsedInput.error)}`
    );
  }

  const result = await handler(parsedInput.data);
  const parsedOutput = tool.output.safeParse(result);

  if (!parsedOutput.success) {
    throw outputValidationError(tool.name, formatParseError(parsedOutput.error));
  }

  if (!isRecord(result)) {
    throw outputValidationError(tool.name, 'expected an object');
  }

  return result;
}
