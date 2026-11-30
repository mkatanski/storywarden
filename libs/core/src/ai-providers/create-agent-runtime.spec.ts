import { describe, expect, it } from 'vitest';
import { defined } from '@storywarden/shared/testing';
import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { OpenAiRuntime } from './adapters/openai/openai-runtime';
import { loadAiConfig } from '../ai/ai-config';
import { createAgentRuntime } from './create-agent-runtime';

describe('createAgentRuntime', () => {
  it('picks the OpenAI adapter for STORYWARDEN_PROVIDER=openai_api', () => {
    const runtime = createAgentRuntime(
      defined(loadAiConfig({ STORYWARDEN_PROVIDER: 'openai_api', OPENAI_API_KEY: 'sk-test' }))
    );

    expect(runtime).toBeInstanceOf(OpenAiRuntime);
    expect(runtime.description).toEqual({ provider: 'openai', model: 'gpt-6.2-sol' });
  });

  it('picks the Claude adapter for STORYWARDEN_PROVIDER=anthropic_api', () => {
    const runtime = createAgentRuntime(
      defined(
        loadAiConfig({ STORYWARDEN_PROVIDER: 'anthropic_api', ANTHROPIC_API_KEY: 'test-key' })
      )
    );

    expect(runtime).toBeInstanceOf(ClaudeRuntime);
    expect(runtime.description).toEqual({ provider: 'claude', model: 'claude-opus-5-5' });
  });
});
