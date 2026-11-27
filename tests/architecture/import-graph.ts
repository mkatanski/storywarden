import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * The import graph of `src/` between units: a unit is `domains/<domain>` for files under
 * `src/domains/`, `plugins/<plugin>` for files under `src/plugins/`, and the top-level folder for
 * every other file.
 */
export type UnitGraph = Map<string, Set<string>>;

const packageImportsSchema = z.object({ imports: z.record(z.string(), z.string()) });

// Static `import … from`, `export … from`, side-effect `import '…'`, and dynamic `import('…')`.
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;

function listSourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      return listSourceFiles(full);
    }

    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function unitOf(srcRoot: string, file: string): string {
  const [top, second] = path.relative(srcRoot, file).split(path.sep);

  return top === 'domains' || top === 'plugins' ? `${top}/${second}` : top;
}

function resolveAlias(
  repoRoot: string,
  aliases: Record<string, string>,
  specifier: string
): string | null {
  for (const [key, target] of Object.entries(aliases)) {
    const prefix = key.slice(0, key.indexOf('*'));

    if (key.endsWith('*') && specifier.startsWith(prefix)) {
      return path.resolve(repoRoot, target.replace('*', specifier.slice(prefix.length)));
    }
  }

  return null;
}

/** Builds the unit-level import graph of the folder `srcRoot` (relative to the working directory). */
export function buildUnitGraph(srcRoot: string): UnitGraph {
  const root = path.resolve(srcRoot);
  const repoRoot = path.dirname(root);
  const { imports: aliases } = packageImportsSchema.parse(
    JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  );
  const graph: UnitGraph = new Map();

  for (const file of listSourceFiles(root)) {
    const from = unitOf(root, file);
    const edges = graph.get(from) ?? new Set<string>();
    graph.set(from, edges);

    for (const match of fs.readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      const specifier = match[1];
      const target = specifier.startsWith('#')
        ? resolveAlias(repoRoot, aliases, specifier)
        : specifier.startsWith('.')
          ? path.resolve(path.dirname(file), specifier)
          : null;

      if (target && target.startsWith(root + path.sep)) {
        const to = unitOf(root, target);

        if (to !== from) {
          edges.add(to);
        }
      }
    }
  }

  return graph;
}

/** Every cycle in the graph, each reported once, starting from its smallest node. */
export function findCycles(graph: UnitGraph): string[][] {
  const cycles = new Map<string, string[]>();
  const done = new Set<string>();
  const stack: string[] = [];

  const visit = (node: string) => {
    stack.push(node);

    for (const next of graph.get(node) ?? []) {
      const onStack = stack.indexOf(next);

      if (onStack !== -1) {
        const cycle = stack.slice(onStack);
        const start = cycle.indexOf([...cycle].sort()[0] ?? next);
        const normalized = [...cycle.slice(start), ...cycle.slice(0, start)];

        cycles.set(normalized.join(' -> '), normalized);
      } else if (!done.has(next)) {
        visit(next);
      }
    }

    stack.pop();
    done.add(node);
  };

  for (const node of [...graph.keys()].sort()) {
    if (!done.has(node)) {
      visit(node);
    }
  }

  return [...cycles.values()];
}
