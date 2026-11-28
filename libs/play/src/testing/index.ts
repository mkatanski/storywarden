// Test support that specs in other projects import as `@storywarden/play/testing`.
// Production code never imports it.
export { createLiveSession } from '../live-session.entry';
export { openStorywarden } from './storywarden';
export type { DisposableStorywarden, OpenStorywardenOptions } from './storywarden';
// The TUI's spec checks that its root module provides the MCP server entry it resolved.
export { McpServerEntry } from '../application/tool-server/mcp-server-entry';
export {
  createCapabilityEnabledSystem,
  createSpellGrantRulesLookups
} from './capability-enabled-system';
export { openPlayStorage } from './play-storage';
export type { PlayStorage } from './play-storage';
export { testAppPaths } from './app-paths';
export { parseGmInput } from './gm-input';
// The TUI may depend only on play and shared, so its specs take core's scripted runtime from here.
export { createScriptedAgentRuntime } from '@storywarden/core/testing';
