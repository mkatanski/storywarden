import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { parseStructuredOutput, StructuredOutputError } from './structured-output';

const draftSchema = z.object({ title: z.string().min(1), tags: z.array(z.string()).default([]) });

function captureError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  throw new Error('Expected the call to throw');
}

describe('parseStructuredOutput', () => {
  it("returns the schema's output for a reply that is JSON and matches it", () => {
    expect(parseStructuredOutput('{"title":"The Bell of Tides"}', draftSchema)).toEqual({
      title: 'The Bell of Tides',
      tags: []
    });
  });

  it('rejects a reply that is not JSON with a StructuredOutputError that keeps the reply', () => {
    const error = captureError(() => parseStructuredOutput('The Bell of Tides', draftSchema));

    expect(error).toBeInstanceOf(StructuredOutputError);
    expect(error).toMatchObject({
      name: 'StructuredOutputError',
      message: 'The model reply is not JSON',
      reply: 'The Bell of Tides',
      cause: expect.any(SyntaxError)
    });
  });

  it('rejects JSON that fails the schema with a StructuredOutputError caused by the zod error', () => {
    const error = captureError(() => parseStructuredOutput('{"title":""}', draftSchema));

    expect(error).toBeInstanceOf(StructuredOutputError);
    expect(error).toMatchObject({
      message: 'The model reply does not match the requested output',
      reply: '{"title":""}',
      cause: expect.any(z.ZodError)
    });
  });
});

describe('StructuredOutputError', () => {
  it('lets an adapter map its own reason for an unusable reply, with or without the text', () => {
    const refusal = new StructuredOutputError('The model refused the request', {
      cause: new Error('stop_reason: refusal')
    });

    expect(refusal).toBeInstanceOf(Error);
    expect(refusal.reply).toBeUndefined();
    expect(refusal.cause).toEqual(new Error('stop_reason: refusal'));
  });
});
