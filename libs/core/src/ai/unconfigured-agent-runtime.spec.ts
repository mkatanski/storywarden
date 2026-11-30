import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AgentRuntime } from './agent-runtime.port';
import { UnconfiguredAgentRuntime } from './unconfigured-agent-runtime';

const PROVIDER_NOT_SET =
  'STORYWARDEN_PROVIDER is not set. Set it to the AI provider the GM runs on: anthropic_api (needs ANTHROPIC_API_KEY) or openai_api (needs OPENAI_API_KEY).';

/** Opens a session on `runtime`, then runs it and asks for a generation, which both reject. */
async function expectRunAndGenerateToReject(runtime: AgentRuntime, message: string) {
  const session = runtime.openSession({ instructions: 'GM rules', toolAccess: { tools: [] } });

  await expect(session.run('I look around.')).rejects.toThrow(message);
  await expect(
    runtime.generate({ input: 'Draft a campaign.', output: z.object({ title: z.string() }) })
  ).rejects.toThrow(message);
}

describe('UnconfiguredAgentRuntime', () => {
  it('opens sessions whose runs, like its generations, say how to choose a provider', async () => {
    const runtime = new UnconfiguredAgentRuntime();

    expect(runtime.description).toEqual({ provider: 'none', model: 'none' });
    await expectRunAndGenerateToReject(runtime, PROVIDER_NOT_SET);
  });

  it('rejects with the reason it is given instead', async () => {
    await expectRunAndGenerateToReject(
      new UnconfiguredAgentRuntime('This process runs no GM.'),
      'This process runs no GM.'
    );
  });
});
