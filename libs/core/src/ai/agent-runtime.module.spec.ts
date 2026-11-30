import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { createScriptedAgentRuntime } from '../testing/scripted-agent-runtime';
import { AgentRuntimeModule } from './agent-runtime.module';
import { AgentRuntime } from './agent-runtime.port';

describe('AgentRuntimeModule', () => {
  it('provides the runtime it is given, whatever the environment names', async () => {
    const { runtime } = createScriptedAgentRuntime();
    const app = await Test.createTestingModule({
      imports: [AgentRuntimeModule.forRuntime(runtime)]
    }).compile();

    try {
      expect(app.get<AgentRuntime>(AgentRuntime)).toBe(runtime);
    } finally {
      await app.close();
    }
  });
});
