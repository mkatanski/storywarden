// Public API of @storywarden/core/mcp: the @Tool decorator, the tool registry, the tool contract
// and the DTO schemas every tool area shares.
export {
  characterSubjectRefInputSchema,
  characterSummaryOutputSchema,
  matchesSchema,
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema,
  stringOrNumberIdInputSchema
} from './common.dto';
export { assertToolOutput } from './tool-contract';
export type { ToolContract } from './tool-contract';
export type {
  RegisteredTool,
  SessionTool,
  SessionToolRegistry,
  ToolProvider,
  ToolRegistry
} from './tool-registry';
export { createToolRegistry } from './tool-registry';
export { Tool } from './tool.decorator';
export type { ToolRegistryOptions } from './tool.decorator';
