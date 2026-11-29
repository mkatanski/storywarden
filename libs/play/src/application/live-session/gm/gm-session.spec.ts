import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentToolAccess } from '@storywarden/core/ai';
import { buildGmLifecycleBrief, buildGmTurnBrief } from './gm-brief';
import { renderGmInput } from './gm-input';
import { createGmSession } from './gm-session';
import { buildGmContract, GM_SESSION_INSTRUCTIONS } from './instructions';
import { gmSessionPaths } from './paths';
import { baseGmLifecycleContext, baseGmRunContext } from '../../../testing/gm-contexts';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { FileSystemTurnContextFiles } from '../../../infrastructure/file-system-turn-context-files';

const turnBrief = buildGmTurnBrief(baseGmRunContext, 'I step onto the bridge.');
const lifecycleBrief = buildGmLifecycleBrief(baseGmLifecycleContext);
const turn = { turnId: 'turn-1', policyVersionId: 2 };

const toolAccess: AgentToolAccess = {
  tools: [],
  mcpStdio: { name: 'codex_dm', command: 'node', args: ['server.js'] }
};

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function setUp() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-gm-session-'));
  tempDirs.push(dataDir);
  const paths = gmSessionPaths(dataDir, 'campaign-1', 'session-1');
  const scripted = createScriptedAgentRuntime();
  const gm = createGmSession({
    runtime: scripted.runtime,
    toolAccess,
    turnContextFiles: new FileSystemTurnContextFiles(),
    ...paths
  });

  return { paths, scripted, gm };
}

describe('GM_SESSION_INSTRUCTIONS', () => {
  it('are the GM contract and the reply line, without Codex-only sentences', () => {
    expect(GM_SESSION_INSTRUCTIONS).toBe(
      `${buildGmContract()}\n\nRespond to the player in immersive plain text.`
    );
    expect(GM_SESSION_INSTRUCTIONS).not.toContain('coding assistant');
    expect(GM_SESSION_INSTRUCTIONS).not.toContain('shell');
  });
});

describe('createGmSession', () => {
  it('opens one session with the GM instructions and the given tool access', async () => {
    const { paths, scripted, gm } = await setUp();
    scripted.queueRuns({ reply: 'The bridge holds.' }, { reply: 'The watch begins.' });

    await expect(gm.runTurn(turnBrief, turn)).resolves.toBe('The bridge holds.');
    await expect(gm.runLifecycle(lifecycleBrief)).resolves.toBe('The watch begins.');

    expect(scripted.sessions).toHaveLength(1);
    expect(scripted.sessions[0]?.instructions).toBe(GM_SESSION_INSTRUCTIONS);
    expect(scripted.sessions[0]?.toolAccess).toBe(toolAccess);
    expect(scripted.sessions[0]?.workDir).toBe(paths.workDir);
    expect(scripted.inputs).toEqual([renderGmInput(turnBrief), renderGmInput(lifecycleBrief)]);
  });

  it('writes the turn context before a turn and clears it before a lifecycle run', async () => {
    const { paths, scripted, gm } = await setUp();
    const seen: string[] = [];
    const recordTurnContext = async () => {
      seen.push(await fs.readFile(paths.turnContextFile, 'utf8'));
      return 'ok';
    };
    scripted.queueRuns(recordTurnContext, recordTurnContext);

    await gm.runTurn(turnBrief, turn);
    await gm.runLifecycle(lifecycleBrief);

    expect(seen).toEqual(['{"turnId":"turn-1","policyVersionId":2}', '{}']);
  });

  it('fails a turn with an empty reply', async () => {
    const { scripted, gm } = await setUp();
    scripted.queueRuns({ reply: '  \n' });

    await expect(gm.runTurn(buildGmTurnBrief(baseGmRunContext, 'I wait.'), turn)).rejects.toThrow(
      'GM run completed without a text response'
    );
  });

  it('fails a lifecycle run with an empty reply', async () => {
    const { scripted, gm } = await setUp();
    scripted.queueRuns({ reply: '' });

    await expect(gm.runLifecycle(lifecycleBrief)).rejects.toThrow(
      'GM lifecycle run completed without a text response'
    );
  });
});
