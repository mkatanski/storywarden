import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { invokeTool } from '../mcp/tool-contract';
import type { AgentTool } from './agent-runtime.port';
import { callAgentTool } from './agent-tool-call';

const rollInput = z.object({ dice: z.string().min(1) });
const rollOutput = z.object({ total: z.number() });

/** A tool built on the registry's own contract, so input validation runs as it does in play. */
function rollTool(roll: (dice: string) => Promise<number>): AgentTool {
  const tool = { name: 'roll_dice', input: rollInput, output: rollOutput };

  return {
    ...tool,
    description: 'Rolls dice.',
    invoke: (rawInput) =>
      invokeTool(tool, rawInput, async ({ dice }) => ({ total: await roll(dice) }))
  };
}

describe('callAgentTool', () => {
  it("returns the tool's output", async () => {
    const tools = [rollTool(() => Promise.resolve(7))];

    await expect(callAgentTool(tools, 'roll_dice', { dice: '2d6' })).resolves.toEqual({
      ok: true,
      output: { total: 7 }
    });
  });

  it('reports an unknown tool instead of throwing', async () => {
    await expect(callAgentTool([], 'open_portal', {})).resolves.toEqual({
      ok: false,
      error: 'Unknown tool: open_portal'
    });
  });

  it("reports input the tool's schema rejects instead of throwing", async () => {
    const result = await callAgentTool([rollTool(() => Promise.resolve(7))], 'roll_dice', {});

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      error: expect.stringContaining('Input validation error: Invalid arguments for tool roll_dice')
    });
  });

  it('reports an error the tool throws instead of throwing', async () => {
    const tools = [rollTool(() => Promise.reject(new Error('The dice tower is closed')))];

    await expect(callAgentTool(tools, 'roll_dice', { dice: '1d20' })).resolves.toEqual({
      ok: false,
      error: 'The dice tower is closed'
    });
  });
});
