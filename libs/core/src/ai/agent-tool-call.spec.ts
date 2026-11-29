import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { invokeTool } from '../mcp/tool-contract';
import { callAgentTool } from './agent-tool-call';
import type { AgentTool } from './agent-runtime.port';

const rollInput = z.object({ sides: z.number().int().min(2) });
const rollOutput = z.object({ total: z.number() });

const rollDice: AgentTool = {
  name: 'roll_dice',
  description: 'Rolls one die.',
  input: rollInput,
  output: rollOutput,
  invoke: (rawInput) =>
    invokeTool({ name: 'roll_dice', input: rollInput, output: rollOutput }, rawInput, (input) =>
      Promise.resolve({ total: input.sides })
    )
};

const brokenTool: AgentTool = {
  name: 'broken',
  description: 'Always fails.',
  input: z.object({}),
  output: z.object({}),
  invoke: () => Promise.reject(new Error('The scene is closed'))
};

describe('callAgentTool', () => {
  it("returns the tool's output for a valid call", async () => {
    await expect(callAgentTool([brokenTool, rollDice], 'roll_dice', { sides: 6 })).resolves.toEqual(
      { ok: true, output: { total: 6 } }
    );
  });

  it('reports an unknown tool without calling any', async () => {
    await expect(callAgentTool([rollDice], 'cast_spell', {})).resolves.toEqual({
      ok: false,
      error: 'Unknown tool: cast_spell'
    });
  });

  it('reports input the tool rejects with its validation message', async () => {
    const result = await callAgentTool([rollDice], 'roll_dice', { sides: 1 });

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      error: expect.stringContaining('Input validation error: Invalid arguments for tool roll_dice')
    });
  });

  it('reports an error the tool throws instead of throwing it', async () => {
    await expect(callAgentTool([brokenTool], 'broken', {})).resolves.toEqual({
      ok: false,
      error: 'The scene is closed'
    });
  });
});
