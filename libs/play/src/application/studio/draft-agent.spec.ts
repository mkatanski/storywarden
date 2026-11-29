import { describe, expect, it } from 'vitest';
import { toCodexOutputSchema } from '@storywarden/core/ai';
import { createScriptedAgentRuntime, rawReply } from '@storywarden/core/testing';
import { campaignDraftSchema } from './campaign-draft';
import { buildCampaignDraftBrief } from './campaign-draft-brief';
import { generateCampaignDraft } from './draft-agent';
import { NoCampaignDraftError } from './no-campaign-draft.error';

const brief = buildCampaignDraftBrief({ theme: 'ruins', playMode: 'kids' });

describe('generateCampaignDraft', () => {
  it("generates the draft through the runtime with the brief's instructions", async () => {
    const scripted = createScriptedAgentRuntime();
    scripted.queueOutputs({
      title: 'The Bell of Tides',
      synopsis: 'A drowned bell rings beneath the harbour.'
    });

    await expect(generateCampaignDraft(scripted.runtime, brief)).resolves.toEqual({
      title: 'The Bell of Tides',
      synopsis: 'A drowned bell rings beneath the harbour.'
    });
    expect(scripted.generateRequests).toEqual([{ input: brief.instructions }]);
  });

  it.each<{ reply: string; generate: () => unknown }>([
    { reply: 'a reply that is not JSON', generate: () => rawReply('The Bell of Tides') },
    { reply: 'a reply without a synopsis', generate: () => ({ title: 'The Bell of Tides' }) },
    { reply: 'an empty title', generate: () => ({ title: '', synopsis: 'x' }) },
    { reply: 'a blank title', generate: () => ({ title: '  ', synopsis: 'x' }) }
  ])('answers $reply with the no-draft error, not a parse error', async ({ generate }) => {
    const scripted = createScriptedAgentRuntime({ generate });
    const generated = generateCampaignDraft(scripted.runtime, brief);

    await expect(generated).rejects.toThrow(NoCampaignDraftError);
    await expect(generated).rejects.toThrow(/^Campaign studio did not return a draft$/);
  });

  it.each([
    new Error('Codex is not logged in'),
    // A transport failure, such as a malformed stream event, is not the model's reply.
    new SyntaxError('Unexpected end of JSON input')
  ])('passes the runtime failing ($message) through unchanged', async (failure) => {
    const scripted = createScriptedAgentRuntime({
      generate: () => {
        throw failure;
      }
    });

    await expect(generateCampaignDraft(scripted.runtime, brief)).rejects.toBe(failure);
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
