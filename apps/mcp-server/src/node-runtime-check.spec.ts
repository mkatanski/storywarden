import { describe, expect, it } from 'vitest';
import { unsupportedNodeMessage, type NodeRuntime } from './node-runtime-check';

/** A Node of `version` whose node:sqlite loads. */
function nodeWithSqlite(version: string): NodeRuntime {
  return { version: `v${version}`, versions: { node: version }, getBuiltinModule: () => ({}) };
}

function messageFor(version: string) {
  return (
    `The Storywarden MCP server needs Node.js 24.15 or newer, with node:sqlite; this is Node.js ` +
    `${version}. In Claude Desktop, turn on "Use built-in Node.js for MCP" in ` +
    'Settings > Extensions > Advanced settings, or install a newer Node.js.'
  );
}

describe('unsupportedNodeMessage', () => {
  it('accepts the running Node, which has node:sqlite', () => {
    expect(unsupportedNodeMessage(process)).toBeUndefined();
  });

  it.each(['24.15.0', '24.22.3', '25.0.0', '26.13.0'])(
    'accepts Node %s with node:sqlite',
    (version) => {
      expect(unsupportedNodeMessage(nodeWithSqlite(version))).toBeUndefined();
    }
  );

  it.each([
    [
      'a Node without node:sqlite',
      { version: 'v22.4.1', versions: { node: '22.4.1' }, getBuiltinModule: () => undefined }
    ],
    ['a Node from before getBuiltinModule', { version: 'v20.11.0', versions: { node: '20.11.0' } }],
    // These load node:sqlite, but without all of the API Drizzle's driver and `runInTransaction`
    // use (`setReturnArrays`, `isTransaction`), or before it is a release candidate.
    ['Node 22.14', nodeWithSqlite('22.14.0')],
    ['Node 23.11', nodeWithSqlite('23.11.0')],
    ['Node 24.14', nodeWithSqlite('24.14.1')]
  ])('names the Node version and the Claude Desktop setting on %s', (_name, runtime) => {
    expect(unsupportedNodeMessage(runtime)).toBe(messageFor(runtime.version));
  });
});
