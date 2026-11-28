/**
 * The built MCP server, `apps/mcp-server/dist/main.js`, that the GM's runtime launches for each live
 * session. The app resolves it from its own location (`AppPaths.mcpServerEntry`) and `PlayModule`
 * provides it, because the use cases never compute a path from their own source file.
 */
export class McpServerEntry {
  constructor(readonly path: string) {}
}
