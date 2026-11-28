// Test support that specs in other projects import as `@storywarden/play/testing`.
// Production code never imports it.
export { createLiveSession } from '../application/bootstrap';
export { AppScope } from '../application/scopes/app.scope';
export { createPersistentToolRegistry } from '../application/tool-server/persistent-tool-registry';
export { testAppPaths } from './app-paths';
export { parseGmInput } from './gm-input';
// The TUI may depend only on play and shared, so its specs take core's scripted runtime from here.
export { createScriptedAgentRuntime } from '@storywarden/core/testing';
