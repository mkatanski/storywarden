import { describe, expect, it } from 'vitest';
import { unsupportedNodeMessage } from './node-runtime-check';

describe('unsupportedNodeMessage', () => {
  it('accepts the running Node, which has node:sqlite', () => {
    expect(unsupportedNodeMessage(process)).toBeUndefined();
  });

  it.each([
    ['a Node without node:sqlite', { version: 'v22.4.1', getBuiltinModule: () => undefined }],
    ['a Node from before getBuiltinModule', { version: 'v20.11.0' }]
  ])('names the Node version and the Claude Desktop setting on %s', (_name, runtime) => {
    expect(unsupportedNodeMessage(runtime)).toBe(
      `The Storywarden MCP server needs Node.js 24.15 or newer, with node:sqlite; this is Node.js ` +
        `${runtime.version}. In Claude Desktop, turn on "Use built-in Node.js for MCP" in ` +
        'Settings > Extensions > Advanced settings, or install a newer Node.js.'
    );
  });
});
