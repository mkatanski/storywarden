import { describe, it } from 'vitest';
import * as z from 'zod';
import { expect } from '@storywarden/shared/testing';
import { createScriptedAgentRuntime, rawReply } from './scripted-agent-runtime';
import type { AgentSessionSpec, AgentTool } from '../ai/agent-runtime.port';

const echoInput = z.object({ text: z.string() });

const echoTool: AgentTool = {
  name: 'echo',
  description: 'Returns the text it was given.',
  input: echoInput,
  output: z.object({ echoed: z.string() }),
  invoke: (rawInput) => Promise.resolve({ echoed: echoInput.parse(rawInput).text })
};

const failTool: AgentTool = {
  name: 'fail',
  description: 'Always throws.',
  input: z.object({}),
  output: z.object({}),
  invoke: () => Promise.reject(new Error('The fail tool failed.'))
};

function sessionSpec(tools: readonly AgentTool[] = [echoTool, failTool]): AgentSessionSpec {
  return { instructions: 'Run the scene.', toolAccess: { tools }, workDir: 'scripted-work-dir' };
}

describe('createScriptedAgentRuntime', () => {
  it('replays queued runs and calls their tools in process', async () => {
    const scripted = createScriptedAgentRuntime();
    const session = scripted.runtime.openSession(sessionSpec());

    scripted.queueRuns(
      {
        inputIncludes: ['open the door'],
        toolCalls: [{ name: 'echo', arguments: { text: 'creak' } }],
        reply: 'The door creaks open.'
      },
      async ({ input, callTool }) =>
        `Echoed ${JSON.stringify(await callTool('echo', { text: input }))}`
    );

    await expect(session.run('I open the door.')).resolves.toBe('The door creaks open.');
    await expect(session.run('hello')).resolves.toBe('Echoed {"echoed":"hello"}');
    expect(scripted.toolCalls).toEqual([
      { name: 'echo', arguments: { text: 'creak' }, result: { echoed: 'creak' } },
      { name: 'echo', arguments: { text: 'hello' }, result: { echoed: 'hello' } }
    ]);
    expect(scripted.remainingRuns()).toBe(0);
  });

  it('answers with respond when nothing is queued', async () => {
    const scripted = createScriptedAgentRuntime({
      respond: ({ input, spec }) => `${spec.instructions} ${input}`
    });
    const session = scripted.runtime.openSession(sessionSpec());

    scripted.queueRuns({ reply: 'Queued reply.' });

    await expect(session.run('first')).resolves.toBe('Queued reply.');
    await expect(session.run('second')).resolves.toBe('Run the scene. second');
  });

  it('fails loudly on an unscripted run', async () => {
    const scripted = createScriptedAgentRuntime();
    const session = scripted.runtime.openSession(sessionSpec());

    await expect(session.run('Where am I?')).rejects.toThrow(
      'Unscripted agent run for input:\nWhere am I?'
    );
  });

  it('fails when the input misses an expected fragment', async () => {
    const scripted = createScriptedAgentRuntime();
    const session = scripted.runtime.openSession(sessionSpec());

    scripted.queueRuns({
      inputIncludes: ['door', 'lantern', 'key'],
      toolCalls: [{ name: 'echo', arguments: { text: 'never' } }],
      reply: 'Never sent.'
    });

    await expect(session.run('I open the door.')).rejects.toThrow(
      'Agent run input is missing ["lantern","key"]'
    );
    expect(scripted.toolCalls).toEqual([]);
  });

  it('propagates a tool error out of run', async () => {
    const scripted = createScriptedAgentRuntime();
    const session = scripted.runtime.openSession(sessionSpec());

    scripted.queueRuns({
      toolCalls: [
        { name: 'fail', arguments: {} },
        { name: 'echo', arguments: { text: 'after the failure' } }
      ],
      reply: 'Never sent.'
    });

    await expect(session.run('Attack.')).rejects.toThrow('The fail tool failed.');
    expect(scripted.toolCalls).toEqual([]);
  });

  it('rejects a call to a tool the session does not have', async () => {
    const scripted = createScriptedAgentRuntime({
      respond: async ({ callTool }) => JSON.stringify(await callTool('fail', {}))
    });
    const session = scripted.runtime.openSession(sessionSpec([echoTool]));

    scripted.queueRuns({ toolCalls: [{ name: 'missing', arguments: {} }], reply: 'Never sent.' });

    await expect(session.run('one')).rejects.toThrow('Unknown tool: missing');
    await expect(session.run('two')).rejects.toThrow('Unknown tool: fail');
  });

  it('reads generated output as an adapter does: JSON text through the request schema', async () => {
    const scripted = createScriptedAgentRuntime({ generate: ({ input }) => ({ title: input }) });
    const output = z.object({ title: z.string(), tags: z.array(z.string()).default([]) });

    scripted.queueOutputs({ title: 'Queued', tags: ['a'] }, { title: 3 }, rawReply('Not JSON'));

    await expect(scripted.runtime.generate({ input: 'one', output })).resolves.toEqual({
      title: 'Queued',
      tags: ['a']
    });
    await expect(scripted.runtime.generate({ input: 'two', output })).rejects.toMatchObject({
      name: 'StructuredOutputError',
      cause: expect.any(z.ZodError)
    });
    await expect(scripted.runtime.generate({ input: 'three', output })).rejects.toMatchObject({
      name: 'StructuredOutputError',
      reply: 'Not JSON',
      cause: expect.any(SyntaxError)
    });
    await expect(scripted.runtime.generate({ input: 'Fallback', output })).resolves.toEqual({
      title: 'Fallback',
      tags: []
    });
  });

  it('passes a throw of the scripted generate through as the runtime failing', async () => {
    const failure = new SyntaxError('Unexpected end of stream');
    const scripted = createScriptedAgentRuntime({
      generate: () => {
        throw failure;
      }
    });

    await expect(scripted.runtime.generate({ input: 'x', output: z.object({}) })).rejects.toBe(
      failure
    );
  });

  it('fails loudly on an unscripted generate', async () => {
    const scripted = createScriptedAgentRuntime();

    await expect(
      scripted.runtime.generate({ input: 'Draft a hook.', output: z.object({}) })
    ).rejects.toThrow('Unscripted generate for input:\nDraft a hook.');
  });

  it('describes itself as the scripted provider', () => {
    expect(createScriptedAgentRuntime().runtime.description).toEqual({
      provider: 'scripted',
      model: 'scripted-model'
    });
    expect(createScriptedAgentRuntime({ model: 'gm-test' }).runtime.description).toEqual({
      provider: 'scripted',
      model: 'gm-test'
    });
  });

  it('records sessions, inputs, tool calls and generate requests', async () => {
    const scripted = createScriptedAgentRuntime({ respond: ({ input }) => `Reply to ${input}` });
    const firstSpec = sessionSpec();
    const secondSpec = { ...sessionSpec([echoTool]), instructions: 'Narrate the opening.' };
    const first = scripted.runtime.openSession(firstSpec);
    const second = scripted.runtime.openSession(secondSpec);

    scripted.queueRuns({ toolCalls: [{ name: 'echo', arguments: { text: 'x' } }], reply: 'Done.' });
    scripted.queueOutputs({}, {});

    await first.run('turn one');
    await second.run('opening');
    await first.run('turn two');
    await scripted.runtime.generate({
      instructions: 'Summarise.',
      input: 'recap',
      output: z.object({})
    });
    await scripted.runtime.generate({ input: 'draft', output: z.object({}) });

    expect(scripted.sessions).toEqual([firstSpec, secondSpec]);
    expect(scripted.inputs).toEqual(['turn one', 'opening', 'turn two']);
    expect(scripted.toolCalls).toEqual([
      { name: 'echo', arguments: { text: 'x' }, result: { echoed: 'x' } }
    ]);
    expect(scripted.generateRequests).toStrictEqual([
      { instructions: 'Summarise.', input: 'recap' },
      { input: 'draft' }
    ]);
  });
});
