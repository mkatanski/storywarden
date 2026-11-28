import { parseMcpServerArgs } from '../application/tool-server/launch';
import { createPersistentToolRegistry } from '../application/tool-server/persistent-tool-registry';
import type { AgentSessionSpec } from '@storywarden/core/ai';

/**
 * The registry the MCP server process builds from the launch a GM session hands its runtime.
 * Called inside a scripted run, its tools attribute events to the turn in the turn context file
 * the GM session wrote before the run, as the real MCP process does.
 */
export function openMcpProcessRegistry(spec: AgentSessionSpec) {
  const launch = spec.toolAccess.mcpStdio;

  if (!launch) {
    throw new Error('Expected the GM session to hand the runtime an MCP server launch');
  }

  const options = parseMcpServerArgs(launch.args.slice(launch.args.indexOf('--stdio')));
  const { turnContextFile } = options;

  if (!turnContextFile) {
    throw new Error('Expected the MCP server launch to name a turn context file');
  }

  return { registry: createPersistentToolRegistry(options), turnContextFile };
}
