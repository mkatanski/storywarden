// Test support that specs in other projects import as `@storywarden/core/testing`.
// Production code never imports it.
export type { ScriptedGenerateRequest } from './scripted-agent-runtime';
export { createScriptedAgentRuntime } from './scripted-agent-runtime';
