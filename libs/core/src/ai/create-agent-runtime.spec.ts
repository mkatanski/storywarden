import { describe, expect, it } from 'vitest';
import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { loadAiConfig } from './ai-config';
import { createAgentRuntime } from './create-agent-runtime';

describe('createAgentRuntime', () => {
  it('picks the Codex adapter for the default config', () => {
    const runtime = createAgentRuntime(loadAiConfig({}));

    expect(runtime.description.provider).toBe('codex');
  });

  it('picks the Claude adapter for CODEX_DM_PROVIDER=anthropic_api', () => {
    const runtime = createAgentRuntime(
      loadAiConfig({ CODEX_DM_PROVIDER: 'anthropic_api', ANTHROPIC_API_KEY: 'test-key' })
    );

    expect(runtime).toBeInstanceOf(ClaudeRuntime);
    expect(runtime.description).toEqual({ provider: 'claude', model: 'claude-opus-5-5' });
  });
});
