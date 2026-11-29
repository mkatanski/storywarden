/** What the check reads of the running Node: `process`, whose `getBuiltinModule` Node 20.16 added. */
export type NodeRuntime = {
  readonly version: string;
  readonly versions: { readonly node: string };
  getBuiltinModule?: (id: string) => unknown;
};

/**
 * The oldest Node the server runs on, as `engines` in the root `package.json` says: the first Node
 * 24 in which node:sqlite is a release candidate. Node 22.13 to 22.15 and 23.x load node:sqlite
 * too, but without `StatementSync#setReturnArrays`, which Drizzle's driver calls on every query,
 * or `DatabaseSync#isTransaction`, which `runInTransaction` reads to roll back.
 */
const MINIMUM_NODE = { major: 24, minor: 15 };

function isOlderThanMinimum(nodeVersion: string): boolean {
  const [major = 0, minor = 0] = nodeVersion.split('.').map(Number);

  return major < MINIMUM_NODE.major || (major === MINIMUM_NODE.major && minor < MINIMUM_NODE.minor);
}

/**
 * Why the server cannot run on `runtime`, or `undefined` when it can. The database runs on
 * Node's built-in `node:sqlite`, which an older Node lacks or has without the API the server uses;
 * the server's code imports it, so a Node without it would fail to load the bundle with a bare
 * "No such built-in module", and an older one at the first query. Claude Desktop runs an extension
 * on a system Node of any version once its built-in Node is turned off, so the message names that
 * setting.
 */
export function unsupportedNodeMessage(runtime: NodeRuntime): string | undefined {
  if (
    !isOlderThanMinimum(runtime.versions.node) &&
    runtime.getBuiltinModule?.('node:sqlite') !== undefined
  ) {
    return undefined;
  }

  return (
    `The Storywarden MCP server needs Node.js ${String(MINIMUM_NODE.major)}.` +
    `${String(MINIMUM_NODE.minor)} or newer, with node:sqlite; this is Node.js ${runtime.version}. ` +
    'In Claude Desktop, turn on "Use built-in Node.js for MCP" in Settings > Extensions > ' +
    'Advanced settings, or install a newer Node.js.'
  );
}
