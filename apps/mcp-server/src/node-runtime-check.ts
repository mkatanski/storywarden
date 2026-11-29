/** What the check reads of the running Node: `process`, whose `getBuiltinModule` Node 20.16 added. */
export type NodeRuntime = {
  readonly version: string;
  getBuiltinModule?: (id: string) => unknown;
};

/**
 * Why the server cannot run on `runtime`, or `undefined` when it can. The database runs on
 * Node's built-in `node:sqlite`, which an older Node lacks; the server's code imports it, so such a
 * Node would fail to load the bundle with a bare "No such built-in module". Claude Desktop runs an
 * extension on a system Node of any version once its built-in Node is turned off, so the message
 * names that setting.
 */
export function unsupportedNodeMessage(runtime: NodeRuntime): string | undefined {
  if (runtime.getBuiltinModule?.('node:sqlite') !== undefined) {
    return undefined;
  }

  return (
    `The Storywarden MCP server needs Node.js 24.15 or newer, with node:sqlite; this is Node.js ` +
    `${runtime.version}. In Claude Desktop, turn on "Use built-in Node.js for MCP" in Settings > ` +
    'Extensions > Advanced settings, or install a newer Node.js.'
  );
}
