import { describe, expect, it } from 'vitest';
import { compileJsonSchema } from '@storywarden/shared/util';
import { buildCampaignDraftBrief } from './campaign-draft-brief';

describe('buildCampaignDraftBrief', () => {
  it('asks for a seed of the theme in the play mode', () => {
    const { instructions } = buildCampaignDraftBrief({ theme: 'ruins', playMode: 'kids' });

    expect(instructions).toContain('Theme: ruins');
    expect(instructions).toContain('Match the requested play mode: kids.');
    expect(instructions).toContain('Respond with JSON matching the requested schema.');
  });

  it('describes the draft as a JSON Schema: a title and a synopsis, both required', () => {
    expect(buildCampaignDraftBrief({ theme: 'ruins', playMode: 'solo' }).draftSchema).toEqual({
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1 },
        synopsis: { type: 'string', minLength: 1 }
      },
      required: ['title', 'synopsis'],
      additionalProperties: false
    });
  });

  it('hands out a schema that a JSON Schema validator compiles and that accepts a draft', () => {
    const { draftSchema } = buildCampaignDraftBrief({ theme: 'ruins', playMode: 'solo' });
    const validate = compileJsonSchema(draftSchema);

    expect(validate({ title: 'The Bell of Tides', synopsis: 'A drowned bell rings.' })).toBe(true);
    expect(validate({ title: 'The Bell of Tides' })).toBe(false);
  });
});
