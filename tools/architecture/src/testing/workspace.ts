import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProjectGraphAsync } from '@nx/devkit';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { z } from 'zod';

// The workspace's projects and its real ESLint configuration. The architecture specs take the
// rules from what ESLint resolves out of `eslint.config.mjs`, not from the helpers in `eslint/`,
// so they pin what `npm run lint` applies, and they import nothing across project folders.

export const workspaceRoot = fileURLToPath(new URL('../../../../', import.meta.url));

const BOUNDARY_RULE = '@nx/enforce-module-boundaries';

const manifestSchema = z.object({
  name: z.string(),
  workspaces: z.array(z.string()).optional(),
  nx: z.object({ tags: z.array(z.string()).optional() }).optional()
});

export type Project = { name: string; root: string; tags: readonly string[] };

function readManifest(root: string) {
  return manifestSchema.parse(
    JSON.parse(readFileSync(path.join(workspaceRoot, root, 'package.json'), 'utf8'))
  );
}

/** Every Nx project: the workspace root, whose project lints the tooling, and each npm workspace. */
export function workspaceProjects(): Project[] {
  const workspaces = (readManifest('.').workspaces ?? []).flatMap((pattern) =>
    globSync(`${pattern}/package.json`, { cwd: workspaceRoot }).map((file) => path.dirname(file))
  );
  return ['.', ...workspaces.sort()].map((root) => {
    const manifest = readManifest(root);
    return { name: manifest.name, root, tags: manifest.nx?.tags ?? [] };
  });
}

/** The parts of a resolved configuration the specs read: only what applies to the file. */
type ResolvedConfig = {
  plugins: Partial<Record<string, ESLint.Plugin>>;
  rules: Partial<Record<string, Linter.RuleEntry>>;
};

const resolvedConfigSchema: z.ZodType<ResolvedConfig> = z.object({
  plugins: z.partialRecord(
    z.string(),
    z.custom<ESLint.Plugin>((value) => typeof value === 'object' && value !== null)
  ),
  rules: z.partialRecord(
    z.string(),
    z.custom<Linter.RuleEntry>(
      (value) => Array.isArray(value) || typeof value === 'number' || typeof value === 'string'
    )
  )
});

const eslint = new ESLint({ cwd: workspaceRoot });

/** The plugins and rules ESLint applies to `file`, a path from the workspace root. */
export async function configFor(file: string): Promise<ResolvedConfig> {
  return resolvedConfigSchema.parse(await eslint.calculateConfigForFile(file));
}

const depConstraintSchema = z
  .object({ sourceTag: z.string(), onlyDependOnLibsWithTags: z.array(z.string()) })
  .strict();

export type DepConstraint = z.infer<typeof depConstraintSchema>;

/** The `depConstraints` of the boundary rule, as ESLint applies them to `file`. */
export async function depConstraintsFor(file: string): Promise<DepConstraint[]> {
  const { rules } = await configFor(file);
  const [, options] = z
    .tuple([z.number(), z.object({ depConstraints: z.array(depConstraintSchema) }).strict()])
    .parse(rules[BOUNDARY_RULE]);
  return options.depConstraints;
}

let projectGraph: Promise<unknown> | undefined;

/**
 * Builds the project graph once per run. The boundary rule reads the graph Nx caches, which may be
 * missing (a fresh clone, plain `vitest`) or out of date; building it writes a current one.
 */
function refreshProjectGraph() {
  projectGraph ??= createProjectGraphAsync({ exitOnError: false });
  return projectGraph;
}

/**
 * Lints `code` as the file `file` (a path from the workspace root, which need not exist) with one
 * rule of the real configuration, and returns the messages; none when the configuration does not
 * apply the rule to `file`. Type information is left out, so a probe needs no tsconfig. A message
 * that does not come from the rule, such as a parse error, keeps its source as a prefix.
 */
export async function lintWithRule(ruleId: string, file: string, code: string): Promise<string[]> {
  const { plugins, rules } = await configFor(file);
  const pluginName = ruleId.slice(0, ruleId.lastIndexOf('/'));
  const plugin = plugins[pluginName];
  const setting = rules[ruleId];
  if (setting === undefined) return [];
  if (plugin === undefined) {
    throw new Error(`ESLint applies ${ruleId} to ${file} without its plugin.`);
  }
  if (ruleId === BOUNDARY_RULE) await refreshProjectGraph();

  const linter = new Linter({ cwd: workspaceRoot });
  const messages = linter.verify(
    code,
    [
      {
        files: ['**/*.{ts,tsx}'],
        languageOptions: { parser: tseslint.parser },
        plugins: { [pluginName]: plugin },
        rules: { [ruleId]: setting }
      }
    ],
    { filename: path.join(workspaceRoot, file) }
  );
  return messages.map((message) =>
    message.ruleId === ruleId
      ? message.message
      : `${message.ruleId ?? 'parser'}: ${message.message}`
  );
}
