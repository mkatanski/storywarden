import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AgentRuntime } from './agent-runtime.port';
import { UnconfiguredAgentRuntime } from './unconfigured-agent-runtime';

const PROVIDER_NOT_SET =
  'CODEX_DM_PROVIDER is not set. Set it to the AI provider the GM runs on: anthropic_api (needs ANTHROPIC_API_KEY) or openai_api (needs OPENAI_API_KEY).';

describe('UnconfiguredAgentRuntime', () => {
  it('opens sessions whose runs, like its generations, say how to choose a provider', async () => {
    const runtime: AgentRuntime = new UnconfiguredAgentRuntime();
    const session = runtime.openSession({ instructions: 'GM rules', toolAccess: { tools: [] } });

    expect(runtime.description).toEqual({ provider: 'none', model: 'none' });
    await expect(session.run('I look around.')).rejects.toThrow(PROVIDER_NOT_SET);
    await expect(
      runtime.generate({ input: 'Draft a campaign.', output: z.object({ title: z.string() }) })
    ).rejects.toThrow(PROVIDER_NOT_SET);
  });
});
