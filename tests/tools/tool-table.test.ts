import { afterAll, describe, it } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import {
  closeSessionFixtures,
  createSessionFixture,
  sessionInput
} from '../support/session-runtime-fixture.js';
import { createSessionRuntime } from '#composition/session-runtime.js';
import { toolFixtures } from './tool-fixtures.js';

// Every tool of a session with a turn context, in registration order, as the tools module lists
// them. The table holds tool-class instances, so it needs a session to be built.
const { campaignRuntime } = await createSessionFixture();
const toolTable = createSessionRuntime(campaignRuntime, sessionInput()).tools.registry.tools;

afterAll(closeSessionFixtures);

function fixtureFor(name: string) {
  return defined(toolFixtures.get(name), `${name} fixture`);
}

describe('tool table contract', () => {
  it('has unique tool names', () => {
    expect(new Set(toolTable.map((tool) => tool.name)).size).toBe(toolTable.length);
  });

  it('has a fixture for every tool', () => {
    expect(toolTable.map((tool) => tool.name).filter((name) => !toolFixtures.has(name))).toEqual(
      []
    );
  });

  it('has a fixture for each of the 57 MCP tools', () => {
    expect(toolFixtures.size).toBe(57);
  });

  describe.each(toolTable.map((tool) => [tool.name, tool] as const))('%s', (name, tool) => {
    it('accepts its fixture input', () => {
      expect(tool.input.safeParse(fixtureFor(name).input).success).toBe(true);
    });

    it('parses its input idempotently', () => {
      const once = tool.input.parse(fixtureFor(name).input);

      expect(tool.input.parse(once)).toEqual(once);
    });

    it('accepts its fixture output', () => {
      expect(tool.output.safeParse(fixtureFor(name).output).success).toBe(true);
    });

    it('reports malformed input as validation issues instead of throwing', () => {
      const wrongValues: unknown[] = [undefined, null, 0, '', 'x', [], {}];
      const malformedInputs: unknown[] = [
        ...wrongValues,
        ...Object.keys(fixtureFor(name).input).flatMap((key) =>
          wrongValues.map((value) => ({ ...fixtureFor(name).input, [key]: value }))
        )
      ];

      for (const input of malformedInputs) {
        expect(() => tool.input.safeParse(input), JSON.stringify(input)).not.toThrow();
      }
    });

    it('converts to JSON Schema', () => {
      expect(() => z.toJSONSchema(tool.input, { io: 'input' })).not.toThrow();
      expect(() => z.toJSONSchema(tool.output, { io: 'output' })).not.toThrow();
    });
  });
});
