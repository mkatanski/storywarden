import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { ConfigModule } from '../config/config.module';
import { createScriptedAgentRuntime } from '../testing/scripted-agent-runtime';
import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { CodexRuntime } from './adapters/codex/codex-runtime';
import { OpenAiRuntime } from './adapters/openai/openai-runtime';
import { AgentRuntime } from './agent-runtime.port';
import { AiModule, type AiModuleOptions } from './ai.module';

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
  it("provides the configured provider's adapter", async () => {
    const runtime = await resolveRuntime({ OPENAI_MODEL: 'gpt-test' });

    expect(runtime).toBeInstanceOf(CodexRuntime);
    expect(runtime.description).toEqual({ provider: 'codex', model: 'gpt-test' });
  });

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
  });
});
