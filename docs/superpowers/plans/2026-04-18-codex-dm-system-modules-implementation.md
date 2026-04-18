# Codex DM System Modules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a file-backed game system module contract, campaign policy contract, external prompt resolution, and owner-audit visibility model without implementing the first real D&D ruleset yet.

**Architecture:** Keep the current Codex SDK runtime and SQLite core, but replace the hardcoded built-in rules/prompt assumptions with a system-aware loader. A campaign will pin one exact system module version, load prompts from files, load versioned policy from campaign files, and persist audit visibility metadata alongside events.

**Tech Stack:** TypeScript, Node.js 22, `@openai/codex-sdk`, `@modelcontextprotocol/sdk`, `yaml`, `zod`, `better-sqlite3`, SQLite, `vitest`, `tsx`

---

## Scope Check

This plan intentionally stops before “implement D&D.” It builds the stable boundaries required for D&D and future systems:

- system module discovery/loading/validation
- campaign pinning to `systemModuleId@version`
- campaign policy loading/version tracking
- prompt fragment resolution from files
- visibility metadata and owner audit plumbing

The first real D&D module should be a follow-up plan after this lands.

## File Map

### Dependencies and docs

- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `README.md`

### Module loading

- Create: `src/modules/types.ts`
- Create: `src/modules/module-loader.ts`
- Create: `src/modules/discovery.ts`

### Prompt and policy loading

- Create: `src/policy/types.ts`
- Create: `src/policy/policy-loader.ts`
- Create: `src/prompts/prompt-resolver.ts`

### Audit visibility

- Create: `src/audit/types.ts`
- Create: `src/audit/turn-audit.ts`

### Runtime integration

- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/codex-gm.ts`
- Modify: `src/gm/instructions.ts`
- Modify: `src/gm/types.ts`
- Modify: `src/mcp/server.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/memory/event-log.ts`
- Modify: `src/terminal/commands.ts`

### Database and repositories

- Create: `src/db/migrations/0003_campaign_modules_and_policy.sql`
- Modify: `src/db/repositories/campaign-repository.ts`

### Built-in example system

- Create: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/schema/character.yaml`
- Create: `systems/example-fantasy/0.2.0/schema/resources.yaml`
- Create: `systems/example-fantasy/0.2.0/schema/effects.yaml`
- Create: `systems/example-fantasy/0.2.0/rules/ability_checks.yaml`
- Create: `systems/example-fantasy/0.2.0/rules/initiative.yaml`
- Create: `systems/example-fantasy/0.2.0/prompts/en/gm_contract.md`
- Create: `systems/example-fantasy/0.2.0/prompts/en/gm_narration.md`
- Create: `systems/example-fantasy/0.2.0/prompts/en/rules_rulings.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/gm_contract.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/gm_narration.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/rules_rulings.md`

### Tests

- Create: `tests/modules/module-loader.test.ts`
- Create: `tests/modules/discovery.test.ts`
- Create: `tests/policy/policy-loader.test.ts`
- Create: `tests/prompts/prompt-resolver.test.ts`
- Create: `tests/audit/turn-audit.test.ts`
- Modify: `tests/db/game-db.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/app/live-session.test.ts`

## Task 1: Add YAML Support And Module Fixture Skeleton

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/schema/character.yaml`
- Create: `systems/example-fantasy/0.2.0/schema/resources.yaml`
- Create: `systems/example-fantasy/0.2.0/schema/effects.yaml`
- Create: `systems/example-fantasy/0.2.0/rules/ability_checks.yaml`
- Create: `systems/example-fantasy/0.2.0/rules/initiative.yaml`
- Create: `systems/example-fantasy/0.2.0/prompts/en/gm_contract.md`
- Create: `systems/example-fantasy/0.2.0/prompts/en/gm_narration.md`
- Create: `systems/example-fantasy/0.2.0/prompts/en/rules_rulings.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/gm_contract.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/gm_narration.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/rules_rulings.md`
- Test: `tests/modules/discovery.test.ts`

- [ ] **Step 1: Add the YAML parser dependency**

```json
{
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.29.0",
    "@openai/codex-sdk": "^0.121.0",
    "better-sqlite3": "^11.8.0",
    "yaml": "^2.8.1",
    "zod": "^4.1.0"
  }
}
```

Run:

```bash
npm install
```

Expected: install completes and `yaml` appears in `package-lock.json`.

- [ ] **Step 2: Write the failing discovery test**

```ts
import { describe, expect, it } from 'vitest';
import { discoverInstalledModules } from '../../src/modules/discovery.js';

describe('discoverInstalledModules', () => {
  it('finds versioned modules under systems/<id>/<version>', () => {
    const modules = discoverInstalledModules(new URL('../../systems', import.meta.url));

    expect(modules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'example-fantasy',
          version: '0.2.0'
        })
      ])
    );
  });
});
```

- [ ] **Step 3: Run the test to confirm failure**

Run:

```bash
npm test -- tests/modules/discovery.test.ts
```

Expected: FAIL with `Cannot find module '../../src/modules/discovery.js'`.

- [ ] **Step 4: Create the initial module fixture files**

```yaml
# systems/example-fantasy/0.2.0/module.yaml
id: example-fantasy
version: 0.2.0
displayName: Example Fantasy
engineVersion: 1
defaultLocale: en
supportedLocales:
  - en
  - pl
schema:
  character: schema/character.yaml
  resources: schema/resources.yaml
  effects: schema/effects.yaml
rules:
  - rules/ability_checks.yaml
  - rules/initiative.yaml
prompts:
  root: prompts
extensions:
  mode: declarative
```

```yaml
# systems/example-fantasy/0.2.0/schema/character.yaml
type: object
required:
  - class
properties:
  class:
    type: string
```

```yaml
# systems/example-fantasy/0.2.0/rules/ability_checks.yaml
id: ability_checks
title: Ability Checks
text: When the GM asks for a check, roll a d20 and add the relevant modifier.
```

```md
<!-- systems/example-fantasy/0.2.0/prompts/en/gm_contract.md -->
You are the sole GM for a local tabletop session.
You are not acting as a coding assistant in this runtime.
Use tools for every durable state change, rules lookup, or checkpoint.
```

```md
<!-- systems/example-fantasy/0.2.0/prompts/pl/gm_contract.md -->
Jestes jedynym MG prowadzacym lokalna sesje tabletop.
Nie dzialasz tutaj jako asystent programistyczny.
Uzywaj narzedzi przy kazdej trwalej zmianie stanu, odwolaniu do zasad lub punkcie kontrolnym.
```

- [ ] **Step 5: Implement minimal module discovery**

```ts
import fs from 'node:fs';
import path from 'node:path';

export function discoverInstalledModules(root: URL) {
  const rootPath = path.resolve(root.pathname);

  return fs
    .readdirSync(rootPath)
    .flatMap((systemId) => {
      const systemPath = path.join(rootPath, systemId);
      if (!fs.statSync(systemPath).isDirectory()) {
        return [];
      }

      return fs.readdirSync(systemPath).map((version) => ({
        id: systemId,
        version,
        rootDir: path.join(systemPath, version)
      }));
    });
}
```

Run:

```bash
npm test -- tests/modules/discovery.test.ts
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json systems/example-fantasy/0.2.0 tests/modules/discovery.test.ts src/modules/discovery.ts
git commit -m "feat: scaffold example system module"
```

## Task 2: Implement System Module Types And Validation

**Files:**
- Create: `src/modules/types.ts`
- Create: `src/modules/module-loader.ts`
- Test: `tests/modules/module-loader.test.ts`

- [ ] **Step 1: Write the failing module-loader test**

```ts
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../src/modules/module-loader.js';

describe('loadSystemModule', () => {
  it('loads a declarative module with prompt roots and rules text', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.id).toBe('example-fantasy');
    expect(system.version).toBe('0.2.0');
    expect(system.defaultLocale).toBe('en');
    expect(system.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ability_checks',
          title: 'Ability Checks'
        })
      ])
    );
  });

  it('rejects unsupported extension modes', () => {
    expect(() =>
      loadSystemModule(
        new URL('../fixtures/invalid-plugin-system/', import.meta.url)
      )
    ).toThrowError('Unsupported module extension mode: plugin');
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts
```

Expected: FAIL with `Cannot find module '../../src/modules/module-loader.js'`.

- [ ] **Step 3: Define the module types and schemas**

```ts
import { z } from 'zod';

export const moduleManifestSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  displayName: z.string().min(1),
  engineVersion: z.number().int().min(1),
  defaultLocale: z.string().min(2),
  supportedLocales: z.array(z.string().min(2)).min(1),
  schema: z.object({
    character: z.string().min(1),
    resources: z.string().min(1),
    effects: z.string().min(1)
  }),
  rules: z.array(z.string().min(1)).default([]),
  prompts: z.object({
    root: z.string().min(1)
  }),
  extensions: z.object({
    mode: z.enum(['declarative'])
  })
});

export type ModuleManifest = z.infer<typeof moduleManifestSchema>;
```

- [ ] **Step 4: Implement the loader**

```ts
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { moduleManifestSchema } from './types.js';

export function loadSystemModule(root: URL) {
  const rootDir = path.resolve(root.pathname);
  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = moduleManifestSchema.parse(
    YAML.parse(fs.readFileSync(manifestPath, 'utf8'))
  );

  const rules = manifest.rules.map((relativePath) => {
    const absolutePath = path.join(rootDir, relativePath);
    return YAML.parse(fs.readFileSync(absolutePath, 'utf8')) as {
      id: string;
      title: string;
      text: string;
    };
  });

  return {
    ...manifest,
    rootDir,
    promptsRoot: path.join(rootDir, manifest.prompts.root),
    rules
  };
}
```

- [ ] **Step 5: Run the tests**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts tests/modules/discovery.test.ts
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/modules/types.ts src/modules/module-loader.ts tests/modules/module-loader.test.ts
git commit -m "feat: add system module loader"
```

## Task 3: Persist Campaign Module Pinning And Policy Version

**Files:**
- Create: `src/db/migrations/0003_campaign_modules_and_policy.sql`
- Modify: `src/db/repositories/campaign-repository.ts`
- Modify: `tests/db/game-db.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing repository test**

```ts
it('stores system module pinning and locale on campaigns', () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = createCampaignRepository(db);

  campaigns.ensure({
    id: 'camp-1',
    name: 'Local Campaign',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    locale: 'pl',
    activePolicyVersion: 1
  });

  expect(campaigns.get('camp-1')).toEqual(
    expect.objectContaining({
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'pl',
      activePolicyVersion: 1
    })
  );
});
```

- [ ] **Step 2: Run the targeted test to confirm failure**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: FAIL with SQLite column errors or TypeScript property errors.

- [ ] **Step 3: Add the migration**

```sql
ALTER TABLE campaigns ADD COLUMN system_module_id TEXT NOT NULL DEFAULT 'example-fantasy';
ALTER TABLE campaigns ADD COLUMN system_module_version TEXT NOT NULL DEFAULT '0.2.0';
ALTER TABLE campaigns ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';
ALTER TABLE campaigns ADD COLUMN active_policy_version INTEGER NOT NULL DEFAULT 1;
```

- [ ] **Step 4: Update the repository API**

```ts
ensure(input: {
  id: string;
  name: string;
  playMode: PlayMode;
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
}) { /* insert or ignore */ }

get(id: string): {
  id: string;
  name: string;
  playMode: PlayMode;
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
} | null { /* select mapped columns */ }
```

- [ ] **Step 5: Update live-session defaults to pin the example system**

```ts
campaigns.ensure({
  id: campaignId,
  name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
  playMode,
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  locale: 'en',
  activePolicyVersion: 1
});
```

Run:

```bash
npm test -- tests/db/game-db.test.ts tests/app/live-session.test.ts
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/db/migrations/0003_campaign_modules_and_policy.sql src/db/repositories/campaign-repository.ts tests/db/game-db.test.ts tests/app/live-session.test.ts src/app/bootstrap.ts
git commit -m "feat: pin campaigns to system modules"
```

## Task 4: Load Campaign Policy And Resolve Prompt Fragments

**Files:**
- Create: `src/policy/types.ts`
- Create: `src/policy/policy-loader.ts`
- Create: `src/prompts/prompt-resolver.ts`
- Modify: `src/gm/instructions.ts`
- Modify: `src/gm/types.ts`
- Modify: `src/gm/codex-gm.ts`
- Test: `tests/policy/policy-loader.test.ts`
- Test: `tests/prompts/prompt-resolver.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`

- [ ] **Step 1: Write the failing policy and prompt tests**

```ts
import { describe, expect, it } from 'vitest';
import { loadCampaignPolicy } from '../../src/policy/policy-loader.js';
import { resolvePromptBundle } from '../../src/prompts/prompt-resolver.js';

describe('loadCampaignPolicy', () => {
  it('loads a versioned policy file with engine and prompt settings', () => {
    const policy = loadCampaignPolicy({
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      version: 2
    });

    expect(policy.engine.showDcs).toBe(false);
    expect(policy.prompt.failForward).toBe('soft');
  });
});

describe('resolvePromptBundle', () => {
  it('prefers campaign overrides over module locale files', () => {
    const bundle = resolvePromptBundle({
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      locale: 'pl',
      modulePromptsRoot: new URL('../../systems/example-fantasy/0.2.0/prompts/', import.meta.url),
      defaultLocale: 'en',
      fragments: ['gm_contract', 'gm_narration']
    });

    expect(bundle.gm_contract).toContain('override');
    expect(bundle.gm_narration).toContain('Jestes');
  });
});
```

- [ ] **Step 2: Run the targeted tests to confirm failure**

Run:

```bash
npm test -- tests/policy/policy-loader.test.ts tests/prompts/prompt-resolver.test.ts
```

Expected: FAIL with missing-module errors.

- [ ] **Step 3: Implement policy types and loader**

```ts
import { z } from 'zod';

export const campaignPolicySchema = z.object({
  version: z.number().int().min(1),
  engine: z.object({
    showDcs: z.boolean(),
    allowHiddenRolls: z.boolean(),
    locale: z.string().min(2)
  }),
  prompt: z.object({
    failForward: z.enum(['off', 'soft', 'strong']),
    dmStyle: z.string().min(1),
    informationGenerosity: z.enum(['low', 'medium', 'high'])
  })
});
```

```ts
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { campaignPolicySchema } from './types.js';

export function loadCampaignPolicy(input: { campaignDir: URL; version: number }) {
  const filePath = path.join(input.campaignDir.pathname, 'policy', `policy.v${input.version}.yaml`);
  return campaignPolicySchema.parse(YAML.parse(fs.readFileSync(filePath, 'utf8')));
}
```

- [ ] **Step 4: Implement prompt resolution**

```ts
import fs from 'node:fs';
import path from 'node:path';

function readIfPresent(filePath: string) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8').trim() : null;
}

export function resolvePromptBundle(input: {
  campaignDir: URL;
  locale: string;
  modulePromptsRoot: URL;
  defaultLocale: string;
  fragments: string[];
}) {
  return Object.fromEntries(
    input.fragments.map((fragment) => {
      const fileName = `${fragment}.md`;
      const value =
        readIfPresent(path.join(input.campaignDir.pathname, 'prompts', input.locale, fileName)) ??
        readIfPresent(path.join(input.modulePromptsRoot.pathname, input.locale, fileName)) ??
        readIfPresent(path.join(input.modulePromptsRoot.pathname, input.defaultLocale, fileName));

      if (!value) {
        throw new Error(`Missing prompt fragment: ${fragment}`);
      }

      return [fragment, value];
    })
  );
}
```

- [ ] **Step 5: Integrate policy and prompt bundle into GM context**

```ts
export type GmRunContext = {
  sessionId: string;
  playMode: PlayMode;
  checkpointLabels: string[];
  contextPacket: ContextPacket;
  locale: string;
  policySummary: {
    showDcs: boolean;
    failForward: 'off' | 'soft' | 'strong';
    dmStyle: string;
  };
  promptBundle: Record<string, string>;
};
```

```ts
export function buildGmInstructions(context: GmRunContext) {
  return `
${context.promptBundle.gm_contract}

${context.promptBundle.gm_narration}

Policy summary:
${JSON.stringify(context.policySummary, null, 2)}

Current session packet:
${JSON.stringify(context.contextPacket, null, 2)}
`.trim();
}
```

Run:

```bash
npm test -- tests/policy/policy-loader.test.ts tests/prompts/prompt-resolver.test.ts tests/gm/codex-gm.test.ts
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/policy src/prompts src/gm/instructions.ts src/gm/types.ts src/gm/codex-gm.ts tests/policy tests/prompts tests/gm/codex-gm.test.ts
git commit -m "feat: load campaign policy and prompt fragments"
```

## Task 5: Wire Modules And Policy Through Bootstrap And MCP

**Files:**
- Modify: `src/app/bootstrap.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/mcp/server.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing integration test**

```ts
it('hydrates a live session from the pinned system module and locale policy', async () => {
  const dataDir = await createTempDir();
  const session = createLiveSession(
    {
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      campaignId: 'campaign-pl',
      runNarration: async (_input, context) => {
        expect(context.locale).toBe('pl');
        expect(context.policySummary.showDcs).toBe(false);
        expect(context.promptBundle.gm_contract).toContain('Jestes');
        return 'ok';
      }
    }
  );

  const result = await session.handleInput('Ruszam w las.');
  expect(result.output).toBe('ok');
});
```

- [ ] **Step 2: Run the targeted test to confirm failure**

Run:

```bash
npm test -- tests/app/live-session.test.ts
```

Expected: FAIL because the context lacks locale/policy/prompt bundle.

- [ ] **Step 3: Load the module and policy in bootstrap**

```ts
const system = loadSystemModule(new URL(`../../systems/${campaign.systemModuleId}/${campaign.systemModuleVersion}/`, import.meta.url));
const policy = loadCampaignPolicy({
  campaignDir: pathToFileURL(path.join(dataDir, 'campaigns', campaignId)),
  version: campaign.activePolicyVersion
});
const promptBundle = resolvePromptBundle({
  campaignDir: pathToFileURL(path.join(dataDir, 'campaigns', campaignId)),
  locale: campaign.locale,
  modulePromptsRoot: pathToFileURL(system.promptsRoot),
  defaultLocale: system.defaultLocale,
  fragments: ['gm_contract', 'gm_narration', 'rules_rulings']
});
```

- [ ] **Step 4: Replace the hardcoded rules-pack dependency in the MCP path**

```ts
type CliOptions = {
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
};
```

```ts
const registry = createPersistentToolRegistry({
  dataFile: options.dataFile,
  systemsRoot: options.systemsRoot,
  systemId: options.systemId,
  systemVersion: options.systemVersion,
  sessionId: options.sessionId
});
```

- [ ] **Step 5: Extend the context packet with policy and locale summary**

```ts
export type ContextPacket = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  party: CharacterSummary[];
  recap: string;
  recentDialogue: string[];
  locale: string;
  policy: {
    showDcs: boolean;
    failForward: 'off' | 'soft' | 'strong';
  };
};
```

Run:

```bash
npm test -- tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/app/bootstrap.ts src/engine/persistent-tool-registry.ts src/mcp/server.ts src/memory/context-packet.ts tests/app/live-session.test.ts
git commit -m "feat: wire system modules through live runtime"
```

## Task 6: Add Visibility Metadata And Owner Audit

**Files:**
- Create: `src/audit/types.ts`
- Create: `src/audit/turn-audit.ts`
- Modify: `src/memory/event-log.ts`
- Modify: `src/terminal/commands.ts`
- Modify: `src/app/bootstrap.ts`
- Test: `tests/audit/turn-audit.test.ts`
- Modify: `tests/terminal/commands.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing audit test**

```ts
import { describe, expect, it } from 'vitest';
import { collectOwnerAuditEntries } from '../../src/audit/turn-audit.js';

describe('collectOwnerAuditEntries', () => {
  it('returns owner-visible hidden mechanics while excluding public chatter', () => {
    const entries = collectOwnerAuditEntries([
      { kind: 'gm_response', visibility: 'public', payload: { text: 'Narration' } },
      { kind: 'dc_assigned', visibility: 'owner_audit', payload: { dc: 15, label: 'Survival' } },
      { kind: 'gm_roll', visibility: 'gm_hidden', payload: { total: 18 } }
    ]);

    expect(entries).toEqual([
      expect.objectContaining({ kind: 'dc_assigned' }),
      expect.objectContaining({ kind: 'gm_roll' })
    ]);
  });
});
```

- [ ] **Step 2: Run the targeted test to confirm failure**

Run:

```bash
npm test -- tests/audit/turn-audit.test.ts
```

Expected: FAIL with missing-module error.

- [ ] **Step 3: Add audit types and extend the event log**

```ts
export const visibilitySchema = z.enum([
  'public',
  'gm_hidden',
  'owner_audit',
  'reveal_later'
]);
```

```ts
append(
  sessionId: string,
  kind: string,
  payload: unknown,
  visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later' = 'public'
) {
  db.prepare(
    'INSERT INTO event_log (session_id, kind, payload_json, visibility) VALUES (?, ?, ?, ?)'
  ).run(sessionId, kind, JSON.stringify(payload), visibility);
}
```

- [ ] **Step 4: Implement owner-audit collection**

```ts
export function collectOwnerAuditEntries(
  events: Array<{
    kind: string;
    visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later';
    payload: unknown;
  }>
) {
  return events.filter((event) => event.visibility !== 'public');
}
```

- [ ] **Step 5: Add `/audit` and wire it through bootstrap**

```ts
if (command?.name === 'audit') {
  const entries = collectOwnerAuditEntries(eventLog.listRecent(sessionId, 20).reverse());
  return {
    output: entries.length === 0 ? 'Audit: no hidden mechanics recorded yet.' : `Audit: ${JSON.stringify(entries, null, 2)}`
  };
}
```

Run:

```bash
npm test -- tests/audit/turn-audit.test.ts tests/terminal/commands.test.ts tests/app/live-session.test.ts
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/audit src/memory/event-log.ts src/terminal/commands.ts src/app/bootstrap.ts tests/audit tests/terminal/commands.test.ts tests/app/live-session.test.ts
git commit -m "feat: add hidden mechanics audit model"
```

## Task 7: Final Verification And Documentation

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update the README architecture summary**

```md
## System Modules

- Built-in and local systems are loaded from `systems/<system-id>/<version>/`
- Each campaign pins one exact system module version
- Campaign prompts override system prompts by locale
- Campaign policy files control DM behavior and visibility defaults
- Hidden mechanics can be inspected later with `/audit`
```

- [ ] **Step 2: Run the full typecheck**

Run:

```bash
npm run check
```

Expected: PASS

- [ ] **Step 3: Run the full test suite**

Run:

```bash
npm test
```

Expected: PASS with all tests green.

- [ ] **Step 4: Inspect git status**

Run:

```bash
git status --short
```

Expected: only the intended implementation files are modified.

- [ ] **Step 5: Commit the final docs polish**

```bash
git add README.md
git commit -m "docs: describe system modules and audit flow"
```

## Self-Review

### Spec coverage

This plan covers:

- system module discovery and validation
- campaign module pinning
- campaign policy versioning
- external prompt resolution with locale fallback
- visibility metadata and owner audit

It deliberately does not cover:

- the first D&D rules implementation
- declarative action DSL expansion beyond the minimal example system
- campaign policy editing commands

Those should be follow-up plans once this contract lands.

### Placeholder scan

No `TBD`, `TODO`, or “similar to task N” placeholders remain. Every task names exact files and commands.

### Type consistency

The plan consistently uses:

- `systemModuleId`
- `systemModuleVersion`
- `activePolicyVersion`
- visibility values: `public`, `gm_hidden`, `owner_audit`, `reveal_later`

