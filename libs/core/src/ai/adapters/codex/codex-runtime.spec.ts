import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import type { CodexAiConfig } from './config';
import { CodexRuntime, type CreateCodexClient } from './codex-runtime';
import { CODEX_PREAMBLE } from './preamble';
import type { AgentSessionSpec } from '../../agent-runtime.port';
import { StructuredOutputError } from '../../structured-output';

const config: CodexAiConfig = {
  provider: 'codex',
  auth: { kind: 'subscription' },
  model: 'gpt-6.2-sol',
  reasoningEffort: 'medium'
};

const mcpStdio = { name: 'codex_dm', command: '/usr/bin/node', args: ['server.js', '--stdio'] };

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-ai-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function fakeClient(replies: string[]) {
  const run = vi.fn<(input: string, turnOptions?: unknown) => Promise<{ finalResponse: string }>>(
    () => Promise.resolve({ finalResponse: replies.shift() ?? '' })
  );
  const startThread = vi.fn<(options?: unknown) => { run: typeof run }>(() => ({ run }));
  const createClient = vi.fn<CreateCodexClient>(() => ({ startThread }));

  return { run, startThread, createClient };
}

function sessionSpec(workDir: string, instructions = 'GM rules'): AgentSessionSpec {
  return { instructions, toolAccess: { tools: [], mcpStdio }, workDir };
}

describe('CodexRuntime sessions', () => {
  it('opens a session with the preamble, the instructions and the MCP server in the client config', async () => {
    const workDir = await createTempDir();
    const { createClient } = fakeClient([]);
    const runtime = new CodexRuntime(config, createClient);

    expect(createClient).not.toHaveBeenCalled();

    runtime.openSession(sessionSpec(workDir));

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith(config, {
      config: {
        developer_instructions: `${CODEX_PREAMBLE}\n\nGM rules`,
        mcp_servers: { codex_dm: { command: '/usr/bin/node', args: ['server.js', '--stdio'] } }
      }
    });
  });

  it('starts one sandboxed thread lazily in its workspace and reuses it', async () => {
    const workDir = await createTempDir();
    const { run, startThread, createClient } = fakeClient(['first', 'second']);
    const session = new CodexRuntime(config, createClient).openSession(sessionSpec(workDir));

    expect(startThread).not.toHaveBeenCalled();

    await session.run('Turn one.');
    await session.run('Turn two.');

    expect(startThread).toHaveBeenCalledTimes(1);
    expect(startThread).toHaveBeenCalledWith({
      networkAccessEnabled: false,
      sandboxMode: 'read-only',
      skipGitRepoCheck: true,
      workingDirectory: path.join(workDir, 'codex')
    });
    expect(run.mock.calls.map(([input]) => input)).toEqual(['Turn one.', 'Turn two.']);
  });

  it('writes AGENTS.md with the same text as the developer instructions', async () => {
    const workDir = await createTempDir();
    const { createClient } = fakeClient(['ok']);
    const session = new CodexRuntime(config, createClient).openSession(
      sessionSpec(workDir, 'GM rules\nRespond in plain text.')
    );

    await session.run('Hello.');

    await expect(fs.readFile(path.join(workDir, 'codex', 'AGENTS.md'), 'utf8')).resolves.toBe(
      `${CODEX_PREAMBLE}\n\nGM rules\nRespond in plain text.\n`
    );
  });

  it('writes nothing in the work directory outside its own codex/ subdirectory', async () => {
    const workDir = await createTempDir();
    const { createClient } = fakeClient(['ok']);
    const session = new CodexRuntime(config, createClient).openSession(sessionSpec(workDir));

    await session.run('Hello.');

    await expect(fs.readdir(workDir)).resolves.toEqual(['codex']);
  });

  it('returns the final response as is, including an empty one', async () => {
    const workDir = await createTempDir();
    const { createClient } = fakeClient(['  The bridge holds.\n', '']);
    const session = new CodexRuntime(config, createClient).openSession(sessionSpec(workDir));

    await expect(session.run('One.')).resolves.toBe('  The bridge holds.\n');
    await expect(session.run('Two.')).resolves.toBe('');
  });

  it('throws when the session has no stdio MCP server', async () => {
    const workDir = await createTempDir();
    const { createClient } = fakeClient([]);
    const runtime = new CodexRuntime(config, createClient);

    expect(() =>
      runtime.openSession({ instructions: 'GM rules', toolAccess: { tools: [] }, workDir })
    ).toThrow('Codex reaches tools only through an MCP server; toolAccess.mcpStdio is required');
  });

  it('describes provider and model', () => {
    const runtime = new CodexRuntime(config, fakeClient([]).createClient);

    expect(runtime.description).toEqual({ provider: 'codex', model: 'gpt-6.2-sol' });
  });
});

describe('CodexRuntime generate', () => {
  const draftSchema = z.object({ title: z.string().min(1), synopsis: z.string().min(1) });

  it('generates structured output with the schema as JSON Schema', async () => {
    const { run, startThread, createClient } = fakeClient([
      JSON.stringify({ title: 'The Bell of Tides', synopsis: 'A drowned bell rings.' })
    ]);
    const runtime = new CodexRuntime(config, createClient);

    const draft = await runtime.generate({ input: 'Theme: ruins', output: draftSchema });

    expect(draft).toEqual({ title: 'The Bell of Tides', synopsis: 'A drowned bell rings.' });
    expect(createClient).toHaveBeenCalledWith(config);
    expect(startThread).toHaveBeenCalledWith({
      networkAccessEnabled: false,
      sandboxMode: 'read-only',
      skipGitRepoCheck: true,
      workingDirectory: process.cwd()
    });
    expect(run).toHaveBeenCalledWith('Theme: ruins', {
      outputSchema: {
        type: 'object',
        properties: {
          synopsis: { type: 'string', minLength: 1 },
          title: { type: 'string', minLength: 1 }
        },
        required: ['title', 'synopsis'],
        additionalProperties: false
      }
    });
  });

  it('prepends instructions to the input for generate', async () => {
    const { run, createClient } = fakeClient([JSON.stringify({ title: 'T', synopsis: 'S' })]);
    const runtime = new CodexRuntime(config, createClient);

    await runtime.generate({ instructions: 'A', input: 'B', output: draftSchema });

    expect(run.mock.calls[0]?.[0]).toBe('A\n\nB');
  });

  it('rejects a generated reply that is not JSON or does not match the schema with StructuredOutputError', async () => {
    const notJson = new CodexRuntime(config, fakeClient(['not json']).createClient);
    const missingField = new CodexRuntime(
      config,
      fakeClient([JSON.stringify({ title: 'Only a title' })]).createClient
    );

    await expect(notJson.generate({ input: 'x', output: draftSchema })).rejects.toBeInstanceOf(
      StructuredOutputError
    );
    await expect(missingField.generate({ input: 'x', output: draftSchema })).rejects.toBeInstanceOf(
      StructuredOutputError
    );
  });
});
