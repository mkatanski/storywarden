export type ToolFixture = {
  input: Record<string, unknown>;
  /** The MCP reply shape, i.e. what `structuredContent` carries. */
  output: Record<string, unknown>;
};
