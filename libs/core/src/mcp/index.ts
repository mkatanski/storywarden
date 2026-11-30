// Public API of @storywarden/core/mcp: the @Tool decorator, the tool registry, the tool contract
// and the DTO schemas every tool area shares.
export {
  characterSubjectRefInputSchema,
  characterSummaryOutputSchema,
  collectionReconciliationOutputSchema,
  matchesSchema,
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema,
  stringOrNumberIdInputSchema
} from './common.dto';
export { formatParseError } from './parse-error-message';
export { assertToolOutput } from './tool-contract';
export type { ToolContract } from './tool-contract';
export type {
  RegisteredTool,
  SessionTool,
  SessionToolRegistry,
  ToolProvider,
  ToolRegistry
} from './tool-registry';
export { createToolRegistry, createToolRegistryOf } from './tool-registry';
export { SESSION_TOOLS, Tool, ToolKind, toolDecorator } from './tool.decorator';
export type { ToolMethod, ToolOptions, ToolRegistryOptions } from './tool.decorator';
