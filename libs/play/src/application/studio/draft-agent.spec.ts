import { describe, expect, it } from 'vitest';
import { toCodexOutputSchema } from '@storywarden/core/ai';
import { buildStudioPrompt, campaignDraftSchema, createDraftGenerator } from './draft-agent';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';

describe('createDraftGenerator', () => {
  it('generates a draft through the runtime with the studio prompt', async () => {
    const scripted = createScriptedAgentRuntime();
    scripted.queueOutputs({
      title: 'The Bell of Tides',
      synopsis: 'A drowned bell rings beneath the harbour.'
    });

    const draft = await createDraftGenerator(scripted.runtime)({
      theme: 'ruins',
      playMode: 'kids'
    });

    expect(draft).toEqual({
      slug: 'the-bell-of-tides',
      title: 'The Bell of Tides',
      synopsis: 'A drowned bell rings beneath the harbour.'
    });
    expect(scripted.generateRequests).toEqual([
      { input: buildStudioPrompt({ theme: 'ruins', playMode: 'kids' }) }
    ]);
    expect(scripted.generateRequests[0]?.input).toContain('Theme: ruins');
    expect(scripted.generateRequests[0]?.input).toContain('Match the requested play mode: kids');
  });

  it('rejects a blank title', async () => {
    const scripted = createScriptedAgentRuntime();
    scripted.queueOutputs({ title: '  ', synopsis: 'x' });

    await expect(
      createDraftGenerator(scripted.runtime)({ theme: 'ruins', playMode: 'solo' })
    ).rejects.toThrow('Campaign studio did not return a draft');
  });

  it('rejects an empty title with the studio error, not a schema dump', async () => {
    const scripted = createScriptedAgentRuntime();
    scripted.queueOutputs({ title: '', synopsis: 'x' });

    await expect(
      createDraftGenerator(scripted.runtime)({ theme: 'ruins', playMode: 'solo' })
    ).rejects.toThrow(/^Campaign studio did not return a draft$/);
  });

  it('passes errors other than an invalid draft through unchanged', async () => {
    const scripted = createScriptedAgentRuntime({
      generate: () => {
        throw new Error('Codex is not logged in');
      }
    });

    await expect(
      createDraftGenerator(scripted.runtime)({ theme: 'ruins', playMode: 'solo' })
    ).rejects.toThrow('Codex is not logged in');
  });

  it('sends the campaign draft schema to Codex as a strict JSON schema', () => {
    expect(toCodexOutputSchema(campaignDraftSchema)).toEqual({
      type: 'object',
      properties: {
        synopsis: { type: 'string', minLength: 1 },
        title: { type: 'string', minLength: 1 }
      },
      required: ['title', 'synopsis'],
      additionalProperties: false
    });
  });
});
