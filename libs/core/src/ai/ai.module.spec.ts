import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ConfigModule } from '../config/config.module';
import { createScriptedAgentRuntime } from '../testing/scripted-agent-runtime';
import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { OpenAiRuntime } from './adapters/openai/openai-runtime';
import { AgentRuntime } from './agent-runtime.port';
import { AiModule, type AiModuleOptions } from './ai.module';

const PROVIDER_NOT_SET =
  'CODEX_DM_PROVIDER is not set. Set it to the AI provider the GM runs on: anthropic_api (needs ANTHROPIC_API_KEY) or openai_api (needs OPENAI_API_KEY).';

async function resolveRuntime(env: Record<string, string>, options?: AiModuleOptions) {
  const app = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(env), AiModule.forRoot(options)]
  }).compile();

  try {
    return app.get<AgentRuntime>(AgentRuntime);
  } finally {
    await app.close();
  }
}

describe('AiModule', () => {
  it('provides the OpenAI adapter for CODEX_DM_PROVIDER=openai_api', async () => {
    const runtime = await resolveRuntime({
      CODEX_DM_PROVIDER: 'openai_api',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_MODEL: 'gpt-test'
    });

    expect(runtime).toBeInstanceOf(OpenAiRuntime);
    expect(runtime.description).toEqual({ provider: 'openai', model: 'gpt-test' });
  });

  it('provides the Claude adapter for CODEX_DM_PROVIDER=anthropic_api', async () => {
    const runtime = await resolveRuntime({
      CODEX_DM_PROVIDER: 'anthropic_api',
      ANTHROPIC_API_KEY: 'test-key',
      ANTHROPIC_MODEL: 'claude-test'
    });

    expect(runtime).toBeInstanceOf(ClaudeRuntime);
    expect(runtime.description).toEqual({ provider: 'claude', model: 'claude-test' });
  });

  it('provides the runtime it is given instead', async () => {
    const { runtime: scripted } = createScriptedAgentRuntime();

    await expect(resolveRuntime({}, { agentRuntime: scripted })).resolves.toBe(scripted);
    await expect(
      resolveRuntime({}, { agentRuntime: scripted, requireProvider: true })
    ).resolves.toBe(scripted);
  });

  it('without a provider, provides a runtime whose runs and generations say how to choose one', async () => {
    const runtime = await resolveRuntime({ OPENAI_API_KEY: 'sk-test' });
    const session = runtime.openSession({ instructions: 'GM rules', toolAccess: { tools: [] } });

    expect(runtime.description).toEqual({ provider: 'none', model: 'none' });
    await expect(session.run('I look around.')).rejects.toThrow(PROVIDER_NOT_SET);
    await expect(
      runtime.generate({ input: 'Draft a campaign.', output: z.object({ title: z.string() }) })
    ).rejects.toThrow(PROVIDER_NOT_SET);
  });

  it('fails the bootstrap without a provider when it requires one', async () => {
    await expect(resolveRuntime({}, { requireProvider: true })).rejects.toThrow(PROVIDER_NOT_SET);
    await expect(
      resolveRuntime({ CODEX_DM_PROVIDER: '  ' }, { requireProvider: true })
    ).rejects.toThrow(PROVIDER_NOT_SET);
  });
});
