/**
 * What the Codex runtime is told before an agent's own instructions. Codex is a coding agent with
 * a workspace and a shell, so these lines only make sense for it; agents' instructions stay free
 * of them.
 */
export const CODEX_PREAMBLE = [
  'You are not acting as a coding assistant in this runtime.',
  'Do not inspect files, run shell commands, or modify the workspace.',
  'Prefer the available MCP tools over any local command.',
  'This workspace exists only to run this session.'
].join('\n');
