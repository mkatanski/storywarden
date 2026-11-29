import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  ResponseCreateParamsNonStreaming,
  ResponseInputItem
} from 'openai/resources/responses/responses';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { invokeTool } from '../../../mcp/tool-contract';
import {
  compaction,
  completed,
  fakeOpenAiClient,
  functionCall,
  message,
  reasoning
} from '../../../testing/fake-openai-client';
import type { AgentSessionSpec, AgentTool } from '../../agent-runtime.port';
import { toJsonSchema } from '../../json-schema';
import { StructuredOutputError } from '../../structured-output';
import type { OpenAiConfig } from './config';
import { MAX_OUTPUT_TOKENS } from './openai-response';
import { OpenAiRuntime } from './openai-runtime';
import { COMPACT_THRESHOLD_TOKENS, MAX_TOOL_ROUNDS } from './openai-session';

const config: OpenAiConfig = {
  provider: 'openai',
  apiKey: 'sk-test',
  model: 'gpt-6.2-sol',
  reasoningEffort: 'medium'
};

const rollInput = z.object({ sides: z.number().int().min(2) });
const rollOutput = z.object({ total: z.number() });
const rolls: unknown[] = [];

const rollDice: AgentTool = {
  name: 'roll_dice',
  description: 'Rolls one die.',
  input: rollInput,
  output: rollOutput,
  invoke: (rawInput) =>
    invokeTool({ name: 'roll_dice', input: rollInput, output: rollOutput }, rawInput, (input) => {
      rolls.push(input);

      return Promise.resolve({ total: input.sides });
    })
};

// An optional field that is not nullable: strict mode cannot take it without changing it.
const sceneInput = z.object({ title: z.string(), mood: z.string().optional() });

const noteScene: AgentTool = {
  name: 'note_scene',
  description: 'Notes the scene.',
  input: sceneInput,
  output: z.object({}),
  invoke: () => Promise.reject(new Error('The scene is closed'))
};

const tempDirs: string[] = [];

afterEach(async () => {
  rolls.length = 0;
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function sessionSpec(workDir = '/nonexistent/session'): AgentSessionSpec {
  return { instructions: 'GM rules', toolAccess: { tools: [rollDice, noteScene] }, workDir };
}

const userInput = (text: string) => ({ role: 'user', content: text });

function inputItemsOf(request: ResponseCreateParamsNonStreaming | undefined): ResponseInputItem[] {
  const input = request?.input;

  if (!Array.isArray(input)) {
    throw new Error('Expected the request input as a list of items');
  }

  return input;
}

describe('OpenAiRuntime sessions', () => {
  it('sends the instructions, the tools and the settings, with nothing stored on OpenAI', async () => {
    const client = fakeOpenAiClient(completed(message('The door creaks.')));
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await session.run('I open the door.');

    expect(client.createClient).toHaveBeenCalledWith(config);
    expect(client.requests()).toEqual([
      {
        model: 'gpt-6.2-sol',
        instructions: 'GM rules',
        input: [userInput('I open the door.')],
        tools: expect.any(Array),
        reasoning: { effort: 'medium' },
        store: false,
        include: ['reasoning.encrypted_content'],
        max_output_tokens: MAX_OUTPUT_TOKENS,
        context_management: [{ type: 'compaction', compact_threshold: COMPACT_THRESHOLD_TOKENS }]
      }
    ]);
  });

  it('sends a tool strict only when strict mode accepts exactly what its schema accepts', async () => {
    const client = fakeOpenAiClient(completed(message('Ok.')));
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await session.run('Go.');

    expect(client.requests()[0]?.tools).toEqual([
      {
        type: 'function',
        name: 'roll_dice',
        description: 'Rolls one die.',
        parameters: { ...toJsonSchema(rollInput, 'input'), additionalProperties: false },
        strict: true
      },
      {
        type: 'function',
        name: 'note_scene',
        description: 'Notes the scene.',
        parameters: toJsonSchema(sceneInput, 'input'),
        strict: false
      }
    ]);
  });

  it('runs the tools the model calls in process and sends their results back', async () => {
    const client = fakeOpenAiClient(
      completed(reasoning('rs_1'), functionCall('call_1', 'roll_dice', { sides: 20 })),
      completed(message('You rolled a 20.'))
    );
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await expect(session.run('I roll.')).resolves.toBe('You rolled a 20.');

    expect(rolls).toEqual([{ sides: 20 }]);
    expect(client.requests()[1]?.input).toEqual([
      userInput('I roll.'),
      reasoning('rs_1'),
      functionCall('call_1', 'roll_dice', { sides: 20 }),
      { type: 'function_call_output', call_id: 'call_1', output: '{"total":20}' }
    ]);
  });

  it('hands every failed call to the model as an error result and carries on', async () => {
    const client = fakeOpenAiClient(
      completed(
        functionCall('call_1', 'note_scene', { title: 'Bridge' }),
        functionCall('call_2', 'cast_spell', {}),
        functionCall('call_3', 'roll_dice', { sides: 1 }),
        functionCall('call_4', 'roll_dice', '{"sides":')
      ),
      completed(message('Something went wrong.'))
    );
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await expect(session.run('Go.')).resolves.toBe('Something went wrong.');

    const outputs = inputItemsOf(client.requests()[1])
      .slice(-4)
      .map((item) => ('output' in item ? item.output : undefined));

    expect(rolls).toEqual([]);
    expect(outputs).toEqual([
      '{"error":"The scene is closed"}',
      '{"error":"Unknown tool: cast_spell"}',
      expect.stringContaining('Input validation error: Invalid arguments for tool roll_dice'),
      '{"error":"The arguments for roll_dice are not valid JSON"}'
    ]);
  });

  it('keeps the whole history for the life of the session', async () => {
    const client = fakeOpenAiClient(
      completed(reasoning('rs_1'), message('The door creaks.')),
      completed(message('A corridor.'))
    );
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await session.run('I open the door.');
    await session.run('I step through.');

    expect(client.requests()[1]?.input).toEqual([
      userInput('I open the door.'),
      reasoning('rs_1'),
      message('The door creaks.'),
      userInput('I step through.')
    ]);
  });

  it('keeps only the latest compaction item and what follows it', async () => {
    const client = fakeOpenAiClient(
      completed(message('One.')),
      completed(compaction('cmp_1'), message('Two.')),
      completed(message('Three.'))
    );
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await session.run('First.');
    await session.run('Second.');
    await session.run('Third.');

    expect(client.requests()[2]?.input).toEqual([
      compaction('cmp_1'),
      message('Two.'),
      userInput('Third.')
    ]);
  });

  it('keeps the tool calls of a failed run, whose effects already happened', async () => {
    const client = fakeOpenAiClient(
      completed(functionCall('call_1', 'roll_dice', { sides: 6 })),
      new Error('Socket closed'),
      completed(message('Where were we?'))
    );
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await expect(session.run('I roll.')).rejects.toThrow('Socket closed');
    await session.run('Again.');

    expect(client.requests()[2]?.input).toEqual([
      userInput('I roll.'),
      functionCall('call_1', 'roll_dice', { sides: 6 }),
      { type: 'function_call_output', call_id: 'call_1', output: '{"total":6}' },
      userInput('Again.')
    ]);
  });

  it('keeps each session to its own history', async () => {
    const client = fakeOpenAiClient(completed(message('One.')), completed(message('Two.')));
    const runtime = new OpenAiRuntime(config, client.createClient);

    await runtime.openSession(sessionSpec()).run('First session.');
    await runtime.openSession(sessionSpec()).run('Second session.');

    expect(client.requests()[1]?.input).toEqual([userInput('Second session.')]);
  });

  it('returns the final text as is, including an empty one', async () => {
    const client = fakeOpenAiClient(
      completed(message('  The bridge holds.\n')),
      completed(reasoning('rs_1'))
    );
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await expect(session.run('One.')).resolves.toBe('  The bridge holds.\n');
    await expect(session.run('Two.')).resolves.toBe('');
  });

  it(`stops a run that is still calling tools after ${String(MAX_TOOL_ROUNDS)} rounds`, async () => {
    const replies = Array.from({ length: MAX_TOOL_ROUNDS }, (_, round) =>
      completed(functionCall(`call_${String(round)}`, 'roll_dice', { sides: 6 }))
    );
    const client = fakeOpenAiClient(...replies);
    const session = new OpenAiRuntime(config, client.createClient).openSession(sessionSpec());

    await expect(session.run('Roll forever.')).rejects.toThrow(
      `The model was still calling tools after ${String(MAX_TOOL_ROUNDS)} rounds, so the run stopped without a reply.`
    );
    expect(client.requests()).toHaveLength(MAX_TOOL_ROUNDS);
  });

  it('writes nothing in the work directory', async () => {
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-openai-'));
    tempDirs.push(workDir);
    const client = fakeOpenAiClient(completed(message('Ok.')));

    await new OpenAiRuntime(config, client.createClient)
      .openSession(sessionSpec(workDir))
      .run('Go.');

    await expect(fs.readdir(workDir)).resolves.toEqual([]);
  });

  it('describes provider and model', () => {
    const runtime = new OpenAiRuntime(config, fakeOpenAiClient().createClient);

    expect(runtime.description).toEqual({ provider: 'openai', model: 'gpt-6.2-sol' });
  });
});

describe('OpenAiRuntime generate', () => {
  const draftSchema = z.object({ title: z.string().min(1), synopsis: z.string().min(1) });
  const draft = { title: 'The Bell of Tides', synopsis: 'A drowned bell rings.' };

  it('asks for structured output in the strict JSON schema of the reply', async () => {
    const client = fakeOpenAiClient(completed(message(JSON.stringify(draft))));
    const runtime = new OpenAiRuntime(config, client.createClient);

    await expect(runtime.generate({ input: 'Theme: ruins', output: draftSchema })).resolves.toEqual(
      draft
    );
    expect(client.requests()).toEqual([
      {
        model: 'gpt-6.2-sol',
        instructions: undefined,
        input: 'Theme: ruins',
        reasoning: { effort: 'medium' },
        store: false,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        text: {
          format: {
            type: 'json_schema',
            name: 'reply',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string', minLength: 1 },
                synopsis: { type: 'string', minLength: 1 }
              },
              required: ['title', 'synopsis'],
              additionalProperties: false
            },
            strict: true
          }
        }
      }
    ]);
  });

  it('sends the instructions as the request instructions', async () => {
    const client = fakeOpenAiClient(completed(message(JSON.stringify(draft))));

    await new OpenAiRuntime(config, client.createClient).generate({
      instructions: 'Be brief.',
      input: 'Theme: ruins',
      output: draftSchema
    });

    expect(client.requests()[0]).toMatchObject({
      instructions: 'Be brief.',
      input: 'Theme: ruins'
    });
  });

  it('sends a schema strict mode cannot take as it is, without strict mode', async () => {
    const optionalSchema = z.object({ title: z.string(), subtitle: z.string().optional() });
    const client = fakeOpenAiClient(completed(message('{"title":"T"}')));

    await expect(
      new OpenAiRuntime(config, client.createClient).generate({
        input: 'x',
        output: optionalSchema
      })
    ).resolves.toEqual({ title: 'T' });
    expect(client.requests()[0]?.text?.format).toMatchObject({
      schema: toJsonSchema(optionalSchema, 'output'),
      strict: false
    });
  });

  it('rejects a reply that is not JSON with StructuredOutputError, keeping the reply', async () => {
    const runtime = new OpenAiRuntime(
      config,
      fakeOpenAiClient(completed(message('not json'))).createClient
    );
    const rejection: unknown = await runtime
      .generate({ input: 'x', output: draftSchema })
      .catch((reason: unknown) => reason);

    expect(rejection).toBeInstanceOf(StructuredOutputError);
    expect(rejection).toMatchObject({ reply: 'not json' });
  });

  it('rejects a reply that does not match the schema with StructuredOutputError', async () => {
    const runtime = new OpenAiRuntime(
      config,
      fakeOpenAiClient(completed(message(JSON.stringify({ title: 'Only a title' })))).createClient
    );

    await expect(runtime.generate({ input: 'x', output: draftSchema })).rejects.toBeInstanceOf(
      StructuredOutputError
    );
  });
});
