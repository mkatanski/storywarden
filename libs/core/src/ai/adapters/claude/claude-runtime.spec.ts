import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { APIError } from '@anthropic-ai/sdk';
import type {
  BetaContentBlock,
  BetaMessageStreamParams,
  BetaRefusalStopDetails,
  BetaStopReason,
  BetaTextBlock,
  BetaThinkingBlock,
  BetaToolUseBlock
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { invokeTool } from '../../../mcp/tool-contract';
import type { AgentSessionSpec, AgentTool } from '../../agent-runtime.port';
import { StructuredOutputError } from '../../structured-output';
import type { ClaudeClient, ClaudeReply, CreateClaudeClient } from './claude-client';
import { ClaudeRuntime } from './claude-runtime';
import { MAX_REQUESTS_PER_RUN } from './claude-session';
import type { ClaudeAiConfig } from './config';

const config: ClaudeAiConfig = {
  provider: 'claude',
  apiKey: 'test-key',
  model: 'claude-opus-5-5',
  effort: 'high'
};

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-claude-'));
  tempDirs.push(dir);

  return dir;
}

function thinking(): BetaThinkingBlock {
  return { type: 'thinking', thinking: '', signature: 'signed-thought' };
}

function text(value: string): BetaTextBlock {
  return { type: 'text', text: value, citations: null };
}

function toolUse(id: string, name: string, input: unknown): BetaToolUseBlock {
  return { type: 'tool_use', id, name, input };
}

function reply(stopReason: BetaStopReason, ...content: BetaContentBlock[]): ClaudeReply {
  return { stop_reason: stopReason, stop_details: null, content };
}

function refusal(details: Pick<BetaRefusalStopDetails, 'category' | 'explanation'>): ClaudeReply {
  return {
    stop_reason: 'refusal',
    stop_details: {
      type: 'refusal',
      fallback_credit_token: null,
      fallback_has_prefill_claim: null,
      recommended_model: null,
      ...details
    },
    content: []
  };
}

/** A stand-in for the Messages API: answers each request with the next queued reply or error. */
function fakeClient(...replies: (ClaudeReply | Error)[]) {
  const requests: BetaMessageStreamParams[] = [];
  const client: ClaudeClient = {
    createMessage(params) {
      requests.push(structuredClone(params));
      const next = replies.shift();

      if (next === undefined) {
        return Promise.reject(new Error('Unscripted request'));
      }

      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    }
  };
  const createClient = vi.fn<CreateClaudeClient>(() => client);

  return { requests, createClient };
}

const rollInput = z.object({ dice: z.string().min(1) });
const rollOutput = z.object({ total: z.number() });

/** A session tool built on the registry's own contract, so input validation runs as in play. */
function tool(name: string, run: (dice: string) => Promise<number>): AgentTool {
  const contract = { name, input: rollInput, output: rollOutput };

  return {
    ...contract,
    description: 'Rolls dice.',
    invoke: (rawInput) =>
      invokeTool(contract, rawInput, async ({ dice }) => ({ total: await run(dice) }))
  };
}

function sessionSpec(workDir: string, tools: readonly AgentTool[] = []): AgentSessionSpec {
  return { instructions: 'GM rules', toolAccess: { tools }, workDir };
}

describe('ClaudeRuntime sessions', () => {
  it('sends a cached system prompt, the tools as JSON Schema, adaptive thinking at the configured effort and compaction', async () => {
    const { requests, createClient } = fakeClient(reply('end_turn', text('Welcome.')));
    const roll = tool('roll_dice', () => Promise.resolve(4));
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir(), [roll])
    );

    await session.run('Hello.');

    expect(requests).toEqual([
      {
        model: 'claude-opus-5-5',
        max_tokens: 64_000,
        betas: ['compact-2026-01-12'],
        system: [{ type: 'text', text: 'GM rules', cache_control: { type: 'ephemeral' } }],
        tools: [
          {
            name: 'roll_dice',
            description: 'Rolls dice.',
            input_schema: {
              type: 'object',
              properties: { dice: { type: 'string', minLength: 1 } },
              required: ['dice']
            }
          }
        ],
        thinking: { type: 'adaptive' },
        output_config: { effort: 'high' },
        cache_control: { type: 'ephemeral' },
        context_management: {
          edits: [
            {
              type: 'compact_20260112',
              trigger: { type: 'input_tokens', value: 150_000 },
              instructions: expect.stringContaining('Do not call any tools')
            }
          ]
        },
        messages: [{ role: 'user', content: 'Hello.' }]
      }
    ]);
  });

  it('creates one client for the runtime, with its config, not one per session', async () => {
    const { createClient } = fakeClient();
    const runtime = new ClaudeRuntime(config, createClient);

    runtime.openSession(sessionSpec(await createTempDir()));
    runtime.openSession(sessionSpec(await createTempDir()));

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith(config);
  });

  it('keeps one append-only history across runs and sends every reply back unchanged', async () => {
    const firstReply = reply('end_turn', thinking(), text('The gate creaks.'));
    const { requests, createClient } = fakeClient(firstReply, reply('end_turn', text('It opens.')));
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir())
    );

    await expect(session.run('I look at the gate.')).resolves.toBe('The gate creaks.');
    await expect(session.run('I push it.')).resolves.toBe('It opens.');

    expect(requests[1]?.messages).toEqual([
      { role: 'user', content: 'I look at the gate.' },
      { role: 'assistant', content: firstReply.content },
      { role: 'user', content: 'I push it.' }
    ]);
    expect(requests[1]?.messages.slice(0, 1)).toEqual(requests[0]?.messages);
    // Everything but the messages stays the same, so the tools and the system prompt stay cached.
    expect({ ...requests[1], messages: [] }).toEqual({ ...requests[0], messages: [] });
  });

  it('runs the tools a reply asks for in process, in order, and sends all results back in one message', async () => {
    const rolled: string[] = [];
    const roll = tool('roll_dice', (dice) => {
      rolled.push(dice);

      return Promise.resolve(dice === '1d20' ? 17 : 7);
    });
    const toolReply = reply(
      'tool_use',
      thinking(),
      toolUse('call-1', 'roll_dice', { dice: '1d20' }),
      toolUse('call-2', 'roll_dice', { dice: '2d6' })
    );
    const { requests, createClient } = fakeClient(toolReply, reply('end_turn', text('A hit.')));
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir(), [roll])
    );

    await expect(session.run('I attack.')).resolves.toBe('A hit.');

    expect(rolled).toEqual(['1d20', '2d6']);
    expect(requests[1]?.messages).toEqual([
      { role: 'user', content: 'I attack.' },
      { role: 'assistant', content: toolReply.content },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'call-1', content: '{"total":17}' },
          { type: 'tool_result', tool_use_id: 'call-2', content: '{"total":7}' }
        ]
      }
    ]);
  });

  it('hands a failed tool call to the model as an error result and carries on', async () => {
    const tools = [
      tool('roll_dice', () => Promise.resolve(3)),
      tool('broken_dice', () => Promise.reject(new Error('The dice tower is closed')))
    ];
    const { requests, createClient } = fakeClient(
      reply(
        'tool_use',
        toolUse('call-1', 'open_portal', {}),
        toolUse('call-2', 'roll_dice', { dice: '' }),
        toolUse('call-3', 'broken_dice', { dice: '1d6' })
      ),
      reply('end_turn', text('The dice misbehave.'))
    );
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir(), tools)
    );

    await expect(session.run('I roll.')).resolves.toBe('The dice misbehave.');

    expect(requests[1]?.messages[2]).toEqual({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'call-1',
          content: 'Unknown tool: open_portal',
          is_error: true
        },
        {
          type: 'tool_result',
          tool_use_id: 'call-2',
          content: expect.stringContaining('Input validation error'),
          is_error: true
        },
        {
          type: 'tool_result',
          tool_use_id: 'call-3',
          content: 'The dice tower is closed',
          is_error: true
        }
      ]
    });
  });

  it('returns the final text as is, including an empty one', async () => {
    const { createClient } = fakeClient(
      reply('end_turn', thinking(), text('  The bridge'), text(' holds.\n')),
      reply('end_turn', thinking())
    );
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir())
    );

    await expect(session.run('One.')).resolves.toBe('  The bridge holds.\n');
    await expect(session.run('Two.')).resolves.toBe('');
  });

  it('takes an input the model answered with no content back out of the history', async () => {
    const { requests, createClient } = fakeClient(
      reply('end_turn'),
      reply('end_turn', text('The fog lifts.'))
    );
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir())
    );

    await expect(session.run('I wait.')).resolves.toBe('');
    await expect(session.run('I wait longer.')).resolves.toBe('The fog lifts.');

    expect(requests[1]?.messages).toEqual([{ role: 'user', content: 'I wait longer.' }]);
  });

  it('rejects a refusal with its category and takes the refused input back out of the history', async () => {
    const { requests, createClient } = fakeClient(
      refusal({ category: 'bio', explanation: 'This touches dual-use biology.' }),
      reply('end_turn', text('The alchemist shrugs.'))
    );
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir())
    );

    await expect(session.run('I brew a plague.')).rejects.toThrow(
      'Claude declined to answer this request (category: bio). This touches dual-use biology.'
    );
    await expect(session.run('I brew a tea instead.')).resolves.toBe('The alchemist shrugs.');

    expect(requests[1]?.messages).toEqual([{ role: 'user', content: 'I brew a tea instead.' }]);
  });

  it('keeps the tool rounds that ran when the run then fails, and the next input follows them', async () => {
    const roll = tool('roll_dice', () => Promise.resolve(12));
    const toolReply = reply('tool_use', toolUse('call-1', 'roll_dice', { dice: '1d20' }));
    const { requests, createClient } = fakeClient(
      toolReply,
      reply('max_tokens', text('The vault door')),
      reply('end_turn', text('The vault stands open.'))
    );
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir(), [roll])
    );

    await expect(session.run('I pick the lock.')).rejects.toThrow('64000-token limit');
    await expect(session.run('I look inside.')).resolves.toBe('The vault stands open.');

    expect(requests[2]?.messages).toEqual([
      { role: 'user', content: 'I pick the lock.' },
      { role: 'assistant', content: toolReply.content },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'call-1', content: '{"total":12}' }]
      },
      { role: 'user', content: 'I look inside.' }
    ]);
  });

  it('rejects a reply cut off at the token limit', async () => {
    const { createClient } = fakeClient(reply('max_tokens', thinking(), text('The dragon')));
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir())
    );

    await expect(session.run('Describe the dragon.')).rejects.toThrow(
      "Claude's reply reached the 64000-token limit before it finished"
    );
  });

  it('rejects a failed request with a message that names the setting to check', async () => {
    const sdkError = APIError.generate(
      401,
      { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
      undefined,
      new Headers()
    );
    const { requests, createClient } = fakeClient(sdkError, reply('end_turn', text('Welcome.')));
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir())
    );

    await expect(session.run('Hello.')).rejects.toThrow(
      'The Anthropic API rejected ANTHROPIC_API_KEY: invalid x-api-key'
    );
    // The failed input left the history, so trying the turn again does not repeat it.
    await expect(session.run('Hello.')).resolves.toBe('Welcome.');
    expect(requests[1]?.messages).toEqual([{ role: 'user', content: 'Hello.' }]);
  });

  it('gives up when the model is still calling tools after the request limit', async () => {
    const roll = tool('roll_dice', () => Promise.resolve(1));
    const endless = Array.from({ length: MAX_REQUESTS_PER_RUN }, (_, index) =>
      reply('tool_use', toolUse(`call-${String(index)}`, 'roll_dice', { dice: '1d4' }))
    );
    const { requests, createClient } = fakeClient(...endless);
    const session = new ClaudeRuntime(config, createClient).openSession(
      sessionSpec(await createTempDir(), [roll])
    );

    await expect(session.run('I keep rolling.')).rejects.toThrow(
      `Claude was still calling tools after ${String(MAX_REQUESTS_PER_RUN)} requests in one run`
    );
    expect(requests).toHaveLength(MAX_REQUESTS_PER_RUN);
  });

  it('writes nothing in the work directory', async () => {
    const workDir = await createTempDir();
    const { createClient } = fakeClient(reply('end_turn', text('Done.')));

    await new ClaudeRuntime(config, createClient).openSession(sessionSpec(workDir)).run('Hello.');

    await expect(fs.readdir(workDir)).resolves.toEqual([]);
  });

  it('describes provider and model', () => {
    const runtime = new ClaudeRuntime(config, fakeClient().createClient);

    expect(runtime.description).toEqual({ provider: 'claude', model: 'claude-opus-5-5' });
  });
});

describe('ClaudeRuntime generate', () => {
  const draftSchema = z.object({ title: z.string().min(1), synopsis: z.string().min(1) });
  const draft = { title: 'The Bell of Tides', synopsis: 'A drowned bell rings.' };

  it('sends the schema as a structured output format and the instructions as the system prompt', async () => {
    const { requests, createClient } = fakeClient(reply('end_turn', text(JSON.stringify(draft))));
    const runtime = new ClaudeRuntime(config, createClient);

    await expect(
      runtime.generate({ instructions: 'Be brief.', input: 'Theme: ruins', output: draftSchema })
    ).resolves.toEqual(draft);

    expect(requests).toEqual([
      {
        model: 'claude-opus-5-5',
        max_tokens: 64_000,
        system: 'Be brief.',
        messages: [{ role: 'user', content: 'Theme: ruins' }],
        thinking: { type: 'adaptive' },
        output_config: {
          effort: 'high',
          format: {
            type: 'json_schema',
            // The API takes no `minLength`; the SDK's transform moves it into the description.
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string', description: '{minLength: 1}' },
                synopsis: { type: 'string', description: '{minLength: 1}' }
              },
              required: ['title', 'synopsis'],
              additionalProperties: false
            }
          }
        }
      }
    ]);
  });

  it('sends no system prompt without instructions', async () => {
    const { requests, createClient } = fakeClient(reply('end_turn', text(JSON.stringify(draft))));

    await new ClaudeRuntime(config, createClient).generate({ input: 'x', output: draftSchema });

    expect(requests[0]).not.toHaveProperty('system');
  });

  it('rejects a reply that does not match the schema with StructuredOutputError', async () => {
    const { createClient } = fakeClient(
      reply('end_turn', text(JSON.stringify({ title: 'Only a title' })))
    );

    await expect(
      new ClaudeRuntime(config, createClient).generate({ input: 'x', output: draftSchema })
    ).rejects.toBeInstanceOf(StructuredOutputError);
  });

  it('rejects a reply that is not JSON with StructuredOutputError', async () => {
    const { createClient } = fakeClient(reply('end_turn', text('not json')));

    await expect(
      new ClaudeRuntime(config, createClient).generate({ input: 'x', output: draftSchema })
    ).rejects.toBeInstanceOf(StructuredOutputError);
  });

  it('rejects a refusal with StructuredOutputError, without reading its content', async () => {
    const { createClient } = fakeClient(refusal({ category: 'cyber', explanation: null }));
    const generated = new ClaudeRuntime(config, createClient).generate({
      input: 'x',
      output: draftSchema
    });

    await expect(generated).rejects.toBeInstanceOf(StructuredOutputError);
    await expect(generated).rejects.toThrow(
      'Claude declined to answer this request (category: cyber).'
    );
  });

  it('rejects a reply cut off at the token limit with StructuredOutputError that names the limit', async () => {
    const { createClient } = fakeClient(
      reply('max_tokens', thinking(), text('{"title": "The Bell'))
    );
    const generated = new ClaudeRuntime(config, createClient).generate({
      input: 'x',
      output: draftSchema
    });

    await expect(generated).rejects.toBeInstanceOf(StructuredOutputError);
    await expect(generated).rejects.toThrow(
      "Claude's reply reached the 64000-token limit before it finished"
    );
    await expect(generated).rejects.toHaveProperty('reply', '{"title": "The Bell');
  });

  it('rejects a failed request or an unexpected stop with an error of its own, not StructuredOutputError', async () => {
    const sdkError = APIError.generate(
      529,
      { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
      undefined,
      new Headers()
    );
    const { createClient } = fakeClient(sdkError, reply('tool_use', toolUse('call-1', 'x', {})));
    const runtime = new ClaudeRuntime(config, createClient);

    for (const message of [
      'The Anthropic API is unavailable or overloaded; try again later: Overloaded',
      "Claude's reply stopped unexpectedly (stop reason: tool_use)"
    ]) {
      const error: unknown = await runtime.generate({ input: 'x', output: draftSchema }).then(
        () => undefined,
        (rejection: unknown) => rejection
      );

      // The studio reads StructuredOutputError as "no draft"; these are failures of the runtime.
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(StructuredOutputError);
      expect(error).toHaveProperty('message', message);
    }
  });
});
