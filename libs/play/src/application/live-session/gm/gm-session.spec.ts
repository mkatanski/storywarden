import { describe, expect, it } from 'vitest';
import type { AgentToolAccess } from '@storywarden/core/ai';
import { buildGmLifecycleBrief, buildGmTurnBrief } from './gm-brief';
import { renderGmInput } from './gm-input';
import { createGmSession } from './gm-session';
import { buildGmContract, GM_SESSION_INSTRUCTIONS } from './instructions';
import { baseGmLifecycleContext, baseGmRunContext } from '../../../testing/gm-contexts';
import { POLICY_PRECEDENCE_RULE } from '../../../testing/gm-contract';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';

const turnBrief = buildGmTurnBrief(baseGmRunContext, 'I step onto the bridge.');
const lifecycleBrief = buildGmLifecycleBrief(baseGmLifecycleContext);

const toolAccess: AgentToolAccess = { tools: [] };

function setUp() {
  const scripted = createScriptedAgentRuntime();
  const gm = createGmSession(scripted.runtime, toolAccess);

  return { scripted, gm };
}

describe('GM_SESSION_INSTRUCTIONS', () => {
  it('are the GM contract and the reply line, without coding-agent sentences', () => {
    expect(GM_SESSION_INSTRUCTIONS).toBe(
      `${buildGmContract()}\n\nRespond to the player in immersive plain text.`
    );
    expect(GM_SESSION_INSTRUCTIONS).not.toContain('coding assistant');
    expect(GM_SESSION_INSTRUCTIONS).not.toContain('shell');
  });
});

describe('the internal GM', () => {
  it('hears in its session and in every step that the policy outranks text replayed from the session', async () => {
    const { scripted, gm } = setUp();
    scripted.queueRuns({ reply: 'The bridge holds.' }, { reply: 'The watch begins.' });

    await gm.runTurn(turnBrief);
    await gm.runLifecycle(lifecycleBrief);

    expect(scripted.sessions[0]?.instructions).toContain(POLICY_PRECEDENCE_RULE);
    expect(scripted.inputs).toHaveLength(2);
    for (const input of scripted.inputs) {
      expect(input).toContain(POLICY_PRECEDENCE_RULE);
    }
  });
});

describe('createGmSession', () => {
  it('opens one session with the GM instructions and the given tool access', async () => {
    const { scripted, gm } = setUp();
    scripted.queueRuns({ reply: 'The bridge holds.' }, { reply: 'The watch begins.' });

    await expect(gm.runTurn(turnBrief)).resolves.toBe('The bridge holds.');
    await expect(gm.runLifecycle(lifecycleBrief)).resolves.toBe('The watch begins.');

    expect(scripted.sessions).toEqual([{ instructions: GM_SESSION_INSTRUCTIONS, toolAccess }]);
    expect(scripted.sessions[0]?.toolAccess).toBe(toolAccess);
    expect(scripted.inputs).toEqual([renderGmInput(turnBrief), renderGmInput(lifecycleBrief)]);
  });

  it('fails a turn with an empty reply', async () => {
    const { scripted, gm } = setUp();
    scripted.queueRuns({ reply: '  \n' });

    await expect(gm.runTurn(buildGmTurnBrief(baseGmRunContext, 'I wait.'))).rejects.toThrow(
      'GM run completed without a text response'
    );
  });

  it('fails a lifecycle run with an empty reply', async () => {
    const { scripted, gm } = setUp();
    scripted.queueRuns({ reply: '' });

    await expect(gm.runLifecycle(lifecycleBrief)).rejects.toThrow(
      'GM lifecycle run completed without a text response'
    );
  });
});
