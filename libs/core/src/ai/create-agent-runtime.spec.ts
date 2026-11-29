import { describe, expect, it } from 'vitest';
import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { CodexRuntime } from './adapters/codex/codex-runtime';
import { OpenAiRuntime } from './adapters/openai/openai-runtime';
import { loadAiConfig } from './ai-config';
import { createAgentRuntime } from './create-agent-runtime';

describe('createAgentRuntime', () => {
  it('picks the Codex adapter for the default config', () => {
    const runtime = createAgentRuntime(loadAiConfig({}));

    expect(runtime).toBeInstanceOf(CodexRuntime);
    expect(runtime.description.provider).toBe('codex');
  });

  it('picks the OpenAI adapter for the explicit API provider', () => {
    const runtime = createAgentRuntime(
      loadAiConfig({ CODEX_DM_PROVIDER: 'openai_api', OPENAI_API_KEY: 'sk-test' })
    );

    expect(runtime).toBeInstanceOf(OpenAiRuntime);
    expect(runtime.description).toEqual({ provider: 'openai', model: 'gpt-6.2-sol' });
  });

  it('picks the Claude adapter for CODEX_DM_PROVIDER=anthropic_api', () => {
    const runtime = createAgentRuntime(
      loadAiConfig({ CODEX_DM_PROVIDER: 'anthropic_api', ANTHROPIC_API_KEY: 'test-key' })
    );

    expect(runtime).toBeInstanceOf(ClaudeRuntime);
    expect(runtime.description).toEqual({ provider: 'claude', model: 'claude-opus-5-5' });
  });
});
