import { ToolKind, toolDecorator } from '@storywarden/core/mcp';
import type { HostConnection } from './host-connection';

/**
 * Play's tools for an MCP client, which take the client connection (`HostConnection`) as the
 * context of each call instead of a session. A kind of their own, so a registry of the contexts'
 * tools (`createToolRegistry`) refuses a host tool class, and TypeScript refuses a host tool whose
 * second parameter is not a connection.
 */
export const HOST_TOOLS = new ToolKind<HostConnection>('HostTool');

/** Marks a method of a host tool class as one host tool (`toolDecorator`). */
export const HostTool = toolDecorator(HOST_TOOLS);
