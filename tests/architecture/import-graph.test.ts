import { describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { buildUnitGraph, findCycles } from './import-graph.js';

describe('findCycles', () => {
  it('finds a cycle in a graph that has one', () => {
    const cycles = findCycles(
      new Map([
        ['a', new Set(['b'])],
        ['b', new Set(['a'])]
      ])
    );

    expect(cycles).toHaveLength(1);
    expect([...cycles[0]].sort()).toEqual(['a', 'b']);
  });

  it('finds no cycle in an acyclic graph', () => {
    const cycles = findCycles(
      new Map([
        ['a', new Set(['b'])],
        ['b', new Set(['c'])],
        ['c', new Set<string>()]
      ])
    );

    expect(cycles).toEqual([]);
  });
});

describe('import graph of src/', () => {
  it('src has no import cycles between top-level folders, domains and plugins', () => {
    expect(findCycles(buildUnitGraph('src'))).toEqual([]);
  });

  it('treats each plugin as its own unit', () => {
    const graph = buildUnitGraph('src');

    expect(graph.get('composition')).toContain('plugins/dnd5e-srd-v1');
    expect([...(graph.get('plugins/dnd5e-srd-v1') ?? [])].sort()).toEqual([
      'domains/actors',
      'domains/rules',
      'shared'
    ]);
    expect(graph.has('plugins')).toBe(false);
  });
});
