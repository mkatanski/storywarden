import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { ConfigModule } from '../config/config.module';
import { AgentRuntime } from '../ai/agent-runtime.port';
import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { OpenAiRuntime } from './adapters/openai/openai-runtime';
import { AiModule } from './ai.module';

const PROVIDER_NOT_SET =
  'STORYWARDEN_PROVIDER is not set. Set it to the AI provider the GM runs on: anthropic_api (needs ANTHROPIC_API_KEY) or openai_api (needs OPENAI_API_KEY).';

async function resolveRuntime(env: Record<string, string>) {
  const app = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(env), AiModule]
  }).compile();

  try {
    return app.get<AgentRuntime>(AgentRuntime);
  } finally {
    await app.close();
  }
}

describe('AiModule', () => {
  it('provides the OpenAI adapter for STORYWARDEN_PROVIDER=openai_api', async () => {
    const runtime = await resolveRuntime({
      STORYWARDEN_PROVIDER: 'openai_api',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_MODEL: 'gpt-test'
    });

    expect(runtime).toBeInstanceOf(OpenAiRuntime);
    expect(runtime.description).toEqual({ provider: 'openai', model: 'gpt-test' });
  });

  it('provides the Claude adapter for STORYWARDEN_PROVIDER=anthropic_api', async () => {
    const runtime = await resolveRuntime({
      STORYWARDEN_PROVIDER: 'anthropic_api',
      ANTHROPIC_API_KEY: 'test-key',
      ANTHROPIC_MODEL: 'claude-test'
    });

    expect(runtime).toBeInstanceOf(ClaudeRuntime);
    expect(runtime.description).toEqual({ provider: 'claude', model: 'claude-test' });
  });

  it('fails the bootstrap without a provider, naming the variable, its values and their keys', async () => {
    await expect(resolveRuntime({ OPENAI_API_KEY: 'sk-test' })).rejects.toThrow(PROVIDER_NOT_SET);
    await expect(resolveRuntime({ STORYWARDEN_PROVIDER: '  ' })).rejects.toThrow(PROVIDER_NOT_SET);
  });
});
