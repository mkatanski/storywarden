# Campaign Session Lifecycle And Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the hidden default campaign/session boot flow with an unattached CLI shell that supports `/systems`, explicit campaign lifecycle commands, guided campaign creation with mandatory first-character onboarding, resumable open sessions, GM-first session openings, and explicit session closure with GM-guided wrap-up.

**Architecture:** Keep `createLiveSession(...)` as the attached session runtime and add a shell-level controller around it rather than rewriting the entire runtime in one pass. Add durable session lifecycle state in SQLite, reuse the existing deterministic services for character onboarding and wrap-up tool use, and extend the GM runtime with lifecycle prompts that stay outside normal turn records.

**Tech Stack:** TypeScript, Node.js 22, `better-sqlite3`, `tsx`, `vitest`, existing SQLite migrations, existing Codex GM runtime, existing deterministic tool registry, existing prompt resolver, existing character creation/import services

---

## Scope Check

This plan implements one cohesive UX/runtime slice:

- persistent session lifecycle state
- unattached CLI shell startup
- `/systems` and `/campaign` command surface
- guided campaign creation with required first-character onboarding
- resume-to-open-session or create-new-session behavior
- GM-first session opening output
- `/campaign end-session` plus GM-guided wrap-up
- docs refresh for the new operator flow

It intentionally stops before:

- a separate `/session ...` command family
- a generic reward or inventory engine
- plugin/hybrid module execution
- a generic declarative wrap-up action DSL
- redesigning every existing play-session command outside the onboarding/session lifecycle needs

## File Map

### Session lifecycle persistence

- Create: `src/db/migrations/0014_session_lifecycle.sql`
- Modify: `src/db/repositories/session-repository.ts`
- Modify: `src/db/repositories/campaign-repository.ts`
- Modify: `tests/db/game-db.test.ts`

### Shell and onboarding

- Create: `src/app/shell.ts`
- Create: `src/app/campaign-services.ts`
- Modify: `src/cli.ts`
- Create: `tests/app/shell.test.ts`

### Attached-session lifecycle GM runs

- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/types.ts`
- Modify: `src/gm/instructions.ts`
- Modify: `src/gm/codex-gm.ts`
- Modify: `src/prompts/prompt-resolver.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/prompts/prompt-resolver.test.ts`

### Example lifecycle prompt fragments

- Create: `systems/example-fantasy/0.2.0/prompts/en/session_opening.md`
- Create: `systems/example-fantasy/0.2.0/prompts/en/session_wrap_up.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/session_opening.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/session_wrap_up.md`

### Docs

- Modify: `README.md`
- Modify: `docs/current-state.md`

## Task 1: Add Durable Session Lifecycle State And Campaign Listing Primitives

**Files:**
- Create: `src/db/migrations/0014_session_lifecycle.sql`
- Modify: `src/db/repositories/session-repository.ts`
- Modify: `src/db/repositories/campaign-repository.ts`
- Modify: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository tests for session status, close semantics, and campaign listing**

Modify `tests/db/game-db.test.ts`:

```ts
it('lists campaigns and enforces one open session per campaign', () => {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const sessions = createSessionRepository(db);

  const ashfallId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const tidewatchId = campaigns.create({
    name: 'Tidewatch',
    playMode: 'mixed',
    systemModuleId: 'reference-adventure',
    systemModuleVersion: '0.1.0',
    activePolicyVersion: 1
  });

  const openAshfallSessionId = sessions.create({
    campaignId: ashfallId,
    title: 'Session 1'
  });

  expect(sessions.get(openAshfallSessionId)).toEqual(
    expect.objectContaining({
      id: openAshfallSessionId,
      campaignId: ashfallId,
      title: 'Session 1',
      status: 'open',
      closedAt: null
    })
  );

  expect(() =>
    sessions.create({
      campaignId: ashfallId,
      title: 'Session 2'
    })
  ).toThrow(/open session/i);

  sessions.close(openAshfallSessionId);

  const secondAshfallSessionId = sessions.create({
    campaignId: ashfallId,
    title: 'Session 2'
  });
  sessions.create({
    campaignId: tidewatchId,
    title: 'Session 1'
  });

  expect(campaigns.list()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: ashfallId,
        name: 'Ashfall',
        playMode: 'solo',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0'
      }),
      expect.objectContaining({
        id: tidewatchId,
        name: 'Tidewatch',
        playMode: 'mixed',
        systemModuleId: 'reference-adventure',
        systemModuleVersion: '0.1.0'
      })
    ])
  );

  expect(sessions.getLatestOpenByCampaign(ashfallId)).toEqual(
    expect.objectContaining({
      id: secondAshfallSessionId,
      title: 'Session 2',
      status: 'open'
    })
  );
  expect(sessions.listByCampaign(ashfallId).map((session) => session.status)).toEqual([
    'open',
    'closed'
  ]);
});
```

- [ ] **Step 2: Run the targeted repository tests to verify they fail**

Run:

```bash
./node_modules/.bin/vitest run tests/db/game-db.test.ts --exclude '.worktrees/**'
```

Expected:

- FAIL because `campaigns.list`, `sessions.close`, `sessions.listByCampaign`, and `sessions.getLatestOpenByCampaign` do not exist yet
- FAIL because `sessions` rows do not yet have `status` or `closedAt`

- [ ] **Step 3: Implement the migration and repository methods**

Create `src/db/migrations/0014_session_lifecycle.sql`:

```sql
ALTER TABLE sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'open'
  CHECK (status IN ('open', 'closed'));

ALTER TABLE sessions ADD COLUMN closed_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_one_open_per_campaign
ON sessions (campaign_id)
WHERE status = 'open';
```

Modify `src/db/repositories/session-repository.ts`:

```ts
type SessionStatus = 'open' | 'closed';

type SessionRecord = {
  id: string;
  campaignId: string;
  title: string;
  recap: string;
  status: SessionStatus;
  closedAt: string | null;
};

export type SessionRepository = {
  ensure(input: {
    id: string;
    campaignId: string;
    title: string;
    recap?: string;
    status?: SessionStatus;
  }): string;
  create(input: { campaignId: string; title: string }): string;
  get(id: string): SessionRecord | null;
  listByCampaign(campaignId: string): SessionRecord[];
  getLatestOpenByCampaign(campaignId: string): SessionRecord | null;
  close(id: string): void;
  updateRecap(id: string, recap: string): void;
  getSceneState(id: string): SceneState | null;
  setSceneState(id: string, sceneState: SceneState): void;
};

create(input: { campaignId: string; title: string }) {
  const id = randomUUID();

  db.prepare(
    `INSERT INTO sessions (id, campaign_id, title, status)
     VALUES (?, ?, ?, 'open')`
  ).run(id, input.campaignId, input.title);

  return id;
},
get(id: string): SessionRecord | null {
  return (
    db
      .prepare(
        `SELECT
           id,
           campaign_id AS campaignId,
           title,
           recap,
           status,
           closed_at AS closedAt
         FROM sessions
         WHERE id = ?`
      )
      .get(id) as SessionRecord | null
  ) ?? null;
},
listByCampaign(campaignId: string): SessionRecord[] {
  return db
    .prepare(
      `SELECT
         id,
         campaign_id AS campaignId,
         title,
         recap,
         status,
         closed_at AS closedAt
       FROM sessions
       WHERE campaign_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(campaignId) as SessionRecord[];
},
getLatestOpenByCampaign(campaignId: string): SessionRecord | null {
  return (
    db
      .prepare(
        `SELECT
           id,
           campaign_id AS campaignId,
           title,
           recap,
           status,
           closed_at AS closedAt
         FROM sessions
         WHERE campaign_id = ?
           AND status = 'open'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`
      )
      .get(campaignId) as SessionRecord | null
  ) ?? null;
},
close(id: string) {
  db.prepare(
    `UPDATE sessions
     SET status = 'closed',
         closed_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND status = 'open'`
  ).run(id);
},
```

Modify `src/db/repositories/campaign-repository.ts`:

```ts
list(): CampaignRecord[] {
  return db
    .prepare(
      `SELECT
         id,
         name,
         play_mode AS playMode,
         system_module_id AS systemModuleId,
         system_module_version AS systemModuleVersion,
         locale,
         active_policy_version AS activePolicyVersion
       FROM campaigns
       ORDER BY created_at DESC, id DESC`
    )
    .all() as CampaignRecord[];
},
```

- [ ] **Step 4: Run the targeted repository tests to verify they pass**

Run:

```bash
./node_modules/.bin/vitest run tests/db/game-db.test.ts --exclude '.worktrees/**'
```

Expected:

- PASS for the new session lifecycle repository test
- PASS for the pre-existing repository tests

- [ ] **Step 5: Commit the persistence layer**

Run:

```bash
git add tests/db/game-db.test.ts src/db/migrations/0014_session_lifecycle.sql src/db/repositories/session-repository.ts src/db/repositories/campaign-repository.ts
git commit -m "feat: add session lifecycle persistence"
```

Expected:

- a clean commit containing only the repository and migration changes

## Task 2: Add An Unattached CLI Shell With `/systems` And `/campaign` Help/List/Status`

**Files:**
- Create: `src/app/shell.ts`
- Modify: `src/cli.ts`
- Create: `tests/app/shell.test.ts`

- [ ] **Step 1: Write the failing shell tests for startup, `/systems`, and `/campaign` help**

Create `tests/app/shell.test.ts`:

```ts
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCliShell } from '../../src/app/shell.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-shell-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCliShell', () => {
  it('starts unattached and advertises the operator entry points', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    expect(shell.getWelcomeMessage()).toContain('/systems');
    expect(shell.getWelcomeMessage()).toContain('/campaign create');
    await expect(shell.handleInput('/campaign')).resolves.toEqual({
      output: expect.stringContaining('/campaign resume <campaign-id>')
    });
    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: expect.stringContaining('No active campaign')
    });
  });

  it('lists installed systems and saved campaigns without attaching to a session', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);

    campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    await expect(shell.handleInput('/systems')).resolves.toEqual({
      output: expect.stringContaining('example-fantasy@0.2.0')
    });
    await expect(shell.handleInput('/campaign list')).resolves.toEqual({
      output: expect.stringContaining('Ashfall')
    });
  });
});
```

- [ ] **Step 2: Run the shell tests to verify they fail**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts --exclude '.worktrees/**'
```

Expected:

- FAIL because `src/app/shell.ts` and `createCliShell(...)` do not exist yet
- FAIL because `src/cli.ts` still boots directly into `createLiveSession(...)`

- [ ] **Step 3: Implement the shell controller and CLI bootstrap**

Create `src/app/shell.ts`:

```ts
import path from 'node:path';
import { loadConfig } from '../config/env.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { discoverInstalledModules } from '../modules/discovery.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { parseCommand } from '../terminal/commands.js';
import { createLiveSession } from './bootstrap.js';

type EnvInput = Record<string, string | undefined>;

type ShellState = {
  activeCampaignId: string | null;
  activeSessionId: string | null;
  attachedSession: ReturnType<typeof createLiveSession> | null;
};

export function createCliShell(env: EnvInput) {
  const config = loadConfig(env);
  const dataDir = path.resolve(config.dataDir);
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const sessions = createSessionRepository(db);
  const state: ShellState = {
    activeCampaignId: null,
    activeSessionId: null,
    attachedSession: null
  };

  function getWelcomeMessage() {
    return [
      'No active campaign or session.',
      'Use /systems to list installed systems.',
      'Use /campaign list to view saved campaigns.',
      'Use /campaign create to start a new campaign.',
      'Use /campaign resume <campaign-id> to reconnect.'
    ].join('\\n');
  }

  function renderCampaignHelp() {
    return [
      'Campaign commands:',
      '/campaign list',
      '/campaign create',
      '/campaign resume <campaign-id>',
      '/campaign end-session',
      '/campaign status',
      '/campaign draft <theme>'
    ].join('\\n');
  }

  async function handleInput(input: string) {
    const command = parseCommand(input);

    if (command?.name === 'systems') {
      const systemsRoot = new URL('../../systems/', import.meta.url);
      const modules = discoverInstalledModules(systemsRoot).map((entry) =>
        loadSystemModule(new URL(`file://${entry.rootDir}/`))
      );

      return {
        output: modules
          .map(
            (system) =>
              `${system.displayName} (${system.id}@${system.version}) | default=${system.defaultLocale} | locales=${system.supportedLocales.join(', ')}`
          )
          .join('\\n')
      };
    }

    if (command?.name === 'campaign') {
      const [action] = command.args;

      if (!action) {
        return { output: renderCampaignHelp() };
      }

      if (action === 'list') {
        const rows = campaigns.list();
        return {
          output:
            rows.length === 0
              ? 'No campaigns.'
              : rows
                  .map((campaign) => {
                    const latestSession = sessions.listByCampaign(campaign.id)[0];
                    return [
                      `${campaign.name} (${campaign.id})`,
                      `${campaign.systemModuleId}@${campaign.systemModuleVersion}`,
                      `play=${campaign.playMode}`,
                      latestSession
                        ? `latest-session=${latestSession.title} [${latestSession.status}]`
                        : 'latest-session=none'
                    ].join(' | ');
                  })
                  .join('\\n')
        };
      }

      if (action === 'status') {
        if (!state.activeCampaignId) {
          return { output: 'No active campaign. Use /campaign create or /campaign resume <campaign-id>.' };
        }

        return {
          output: [
            `Campaign: ${state.activeCampaignId}`,
            `Session: ${state.activeSessionId ?? 'none'}`
          ].join('\\n')
        };
      }
    }

    if (state.attachedSession) {
      return state.attachedSession.handleInput(input);
    }

    return {
      output: 'No active session. Use /campaign create or /campaign resume <campaign-id>.'
    };
  }

  return {
    getWelcomeMessage,
    handleInput
  };
}
```

Modify `src/cli.ts`:

```ts
import { createCliShell } from './app/shell.js';

export async function main(env = process.env) {
  process.loadEnvFile?.();
  loadConfig(env);

  const shell = createCliShell(env);

  console.log(shell.getWelcomeMessage());
  await startRepl(async (line) => handleCliLine(shell, line));
}
```

- [ ] **Step 4: Run the shell tests to verify they pass**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts --exclude '.worktrees/**'
```

Expected:

- PASS for startup shell behavior
- PASS for `/systems`, `/campaign`, `/campaign list`, and `/campaign status`

- [ ] **Step 5: Commit the shell bootstrap**

Run:

```bash
git add src/app/shell.ts src/cli.ts tests/app/shell.test.ts
git commit -m "feat: add unattached cli shell"
```

Expected:

- a clean commit containing the shell entry point and basic shell commands

## Task 3: Add Guided Campaign Creation And Sessionless First-Character Onboarding

**Files:**
- Create: `src/app/campaign-services.ts`
- Modify: `src/app/shell.ts`
- Modify: `tests/app/shell.test.ts`

- [ ] **Step 1: Write the failing shell tests for `/campaign create` and zero-character resume gating**

Modify `tests/app/shell.test.ts`:

```ts
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';

it('guides campaign creation until one playable character exists, then starts play', async () => {
  const dataDir = await createTempDir();
  const shell = createCliShell(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      runNarration: async () => 'GM opening: The campfire gutters in the rain.',
      generateCharacterSuggestion: async () => ({
        narrative: { origin: 'Road warden' },
        stepPrompt: 'Scout or Hedge Mage?',
        suggestedStepId: 'archetype'
      })
    }
  );

  expect((await shell.handleInput('/campaign create')).output).toContain('Choose a system');
  expect((await shell.handleInput('example-fantasy@0.2.0')).output).toContain('Campaign name');
  expect((await shell.handleInput('Misty Vale')).output).toContain('Play mode');
  expect((await shell.handleInput('solo')).output).toContain('/character create');
  expect((await shell.handleInput('/character import apprentice-scout')).output).toContain(
    'GM opening: The campfire gutters in the rain.'
  );
});

it('routes campaign resume back into onboarding when the campaign has no playable characters', async () => {
  const dataDir = await createTempDir();
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);
  const campaigns = createCampaignRepository(db);

  const campaignId = campaigns.create({
    name: 'Empty Road',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });

  const shell = createCliShell({
    OPENAI_API_KEY: 'test-key',
    CODEX_DM_DATA_DIR: dataDir
  });

  await expect(shell.handleInput(`/campaign resume ${campaignId}`)).resolves.toEqual({
    output: expect.stringContaining('Create or import the first playable character')
  });
});
```

- [ ] **Step 2: Run the shell tests to verify they fail**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts --exclude '.worktrees/**'
```

Expected:

- FAIL because `createCliShell(...)` does not yet support shell state or onboarding
- FAIL because `runNarration` / `generateCharacterSuggestion` are not accepted by the shell constructor

- [ ] **Step 3: Implement shared campaign services and the onboarding flow**

Create `src/app/campaign-services.ts`:

```ts
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../db/repositories/character-resource-repository.js';
import { createCharacterEffectRepository } from '../db/repositories/character-effect-repository.js';
import { createCharacterStateProjectionService } from '../character-state/projection-service.js';
import { createCharacterService } from '../characters/service.js';
import { createCharacterCreationService } from '../characters/creation-service.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';

const SYSTEMS_ROOT = path.resolve('systems');

export function createCampaignServices(input: {
  dataDir: string;
  campaignId: string;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
}) {
  const db = createDatabase(path.join(input.dataDir, 'codex-dm.sqlite'));

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const characterResources = createCharacterResourceRepository(db);
  const characterEffects = createCharacterEffectRepository(db);
  const campaign = campaigns.get(input.campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${input.campaignId}`);
  }

  const system = loadSystemModule(
    pathToFileURL(
      resolveContainedPath(SYSTEMS_ROOT, campaign.systemModuleId, campaign.systemModuleVersion)
    )
  );

  const projectionService = createCharacterStateProjectionService({
    resourceRepo: characterResources,
    effectRepo: characterEffects,
    resources: system.resources,
    effects: system.effects
  });

  const characterService = createCharacterService({
    dataDir: input.dataDir,
    repo: characters,
    transaction: <T>(work: () => T) => db.transaction(work)(),
    projectionService,
    system
  });

  const creationService = createCharacterCreationService({
    system,
    suggest: input.generateCharacterSuggestion ?? (async () => ({}))
  });

  const isScopedCharacter = (characterId: string) => {
    const character = characters.get(characterId);
    return (
      !!character &&
      character.campaignId === input.campaignId &&
      character.systemModuleId === campaign.systemModuleId &&
      character.systemModuleVersion === campaign.systemModuleVersion
    );
  };

  return {
    campaign,
    characterService,
    creationService,
    listPlayableCharacters() {
      return characters
        .listSummaries(input.campaignId)
        .filter((summary) => isScopedCharacter(summary.id));
    }
  };
}
```

Modify `src/app/shell.ts`:

```ts
type CreateCampaignState =
  | { kind: 'campaign_create'; step: 'system' }
  | { kind: 'campaign_create'; step: 'name'; systemId: string; systemVersion: string }
  | {
      kind: 'campaign_create';
      step: 'play_mode';
      systemId: string;
      systemVersion: string;
      campaignName: string;
    }
  | {
      kind: 'campaign_create';
      step: 'character';
      campaignId: string;
      campaignName: string;
      playMode: PlayMode;
      services: ReturnType<typeof createCampaignServices>;
      activeDraft: Awaited<
        ReturnType<ReturnType<typeof createCampaignServices>['creationService']['startDraft']>
      > | null;
    };

let onboarding: CreateCampaignState | null = null;

function beginCampaignCreate() {
  onboarding = { kind: 'campaign_create', step: 'system' };
  return {
    output: 'Choose a system by typing <system-id>@<version>. Start with /systems if you need a list.'
  };
}

async function handleCampaignCreateInput(input: string) {
  if (!onboarding || onboarding.kind !== 'campaign_create') {
    return null;
  }

  if (onboarding.step === 'system') {
    const [systemId, systemVersion] = input.split('@');
    if (!systemId || !systemVersion) {
      return { output: 'Enter the system as <system-id>@<version>.' };
    }

    onboarding = { kind: 'campaign_create', step: 'name', systemId, systemVersion };
    return { output: 'Campaign name?' };
  }

  if (onboarding.step === 'name') {
    onboarding = {
      ...onboarding,
      step: 'play_mode',
      campaignName: input.trim()
    };
    return { output: 'Play mode? (solo, kids, mixed)' };
  }

  if (onboarding.step === 'play_mode') {
    const campaignId = campaigns.create({
      name: onboarding.campaignName,
      playMode: playModeSchema.parse(input.trim()),
      systemModuleId: onboarding.systemId,
      systemModuleVersion: onboarding.systemVersion,
      activePolicyVersion: 1
    });

    onboarding = {
      kind: 'campaign_create',
      step: 'character',
      campaignId,
      campaignName: onboarding.campaignName,
      playMode: playModeSchema.parse(input.trim()),
      services: createCampaignServices({
        dataDir,
        campaignId,
        generateCharacterSuggestion: options.generateCharacterSuggestion
      }),
      activeDraft: null
    };

    return {
      output:
        'Create or import the first playable character with /character create <prompt> or /character import <template-id>.'
    };
  }

  return null;
}
```

Continue the shell implementation with onboarding-only character handling:

```ts
async function finishOnboardingIfReady() {
  if (!onboarding || onboarding.kind !== 'campaign_create' || onboarding.step !== 'character') {
    return null;
  }

  if (onboarding.services.listPlayableCharacters().length === 0) {
    return null;
  }

  const sessionId = sessions.create({
    campaignId: onboarding.campaignId,
    title: 'Session 1'
  });

  state.activeCampaignId = onboarding.campaignId;
  state.activeSessionId = sessionId;
  state.attachedSession = createLiveSession(env, {
    campaignId: onboarding.campaignId,
    dataDir,
    sessionId,
    runNarration: options.runNarration,
    runLifecycleNarration: options.runLifecycleNarration,
    generateCharacterSuggestion: options.generateCharacterSuggestion,
    generateDraft: options.generateDraft
  });

  onboarding = null;

  return state.attachedSession.runSessionOpening('new_session');
}

if (command?.name === 'character' && onboarding?.kind === 'campaign_create' && onboarding.step === 'character') {
  const [action, ...rest] = command.args;

  if (action === 'import') {
    const templateId = rest.join(' ').trim();

    onboarding.services.characterService.importLibraryCharacter({
      campaignId: onboarding.campaignId,
      templateId
    });

    return (await finishOnboardingIfReady()) ?? { output: 'Character imported.' };
  }

  if (action === 'create') {
    onboarding = {
      ...onboarding,
      activeDraft: await onboarding.services.creationService.startDraft({
        seedPrompt: rest.join(' ').trim()
      })
    };

    return {
      output: onboarding.activeDraft?.nextPrompt ?? 'Character draft started.'
    };
  }

  if (action === 'choose' && onboarding.activeDraft?.currentStepId) {
    const selection = rest.join(' ').trim();
    const stepId = onboarding.activeDraft.currentStepId;

    try {
      onboarding = {
        ...onboarding,
        activeDraft: onboarding.services.creationService.applyChoice({
          draft: onboarding.activeDraft,
          stepId,
          optionId: selection
        })
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (!message.includes('does not support options')) {
        throw error;
      }

      onboarding = {
        ...onboarding,
        activeDraft: onboarding.services.creationService.applyValue({
          draft: onboarding.activeDraft,
          stepId,
          value: selection
        })
      };
    }

    if (!onboarding.activeDraft?.currentStepId) {
      onboarding.services.characterService.persistCompletedDraft({
        campaignId: onboarding.campaignId,
        draft: onboarding.activeDraft
      });

      return (await finishOnboardingIfReady()) ?? { output: 'Character draft completed.' };
    }

    return {
      output: onboarding.activeDraft.nextPrompt ?? 'Character draft continued.'
    };
  }
}
```

- [ ] **Step 4: Run the shell tests to verify they pass**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts --exclude '.worktrees/**'
```

Expected:

- PASS for the guided create flow
- PASS for the zero-character resume gate

- [ ] **Step 5: Commit the onboarding flow**

Run:

```bash
git add src/app/campaign-services.ts src/app/shell.ts tests/app/shell.test.ts
git commit -m "feat: add campaign creation onboarding"
```

Expected:

- a clean commit containing the sessionless onboarding path

## Task 4: Add GM-First Session Opening As A Lifecycle Run Outside Normal Turns

**Files:**
- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/types.ts`
- Modify: `src/gm/instructions.ts`
- Modify: `src/gm/codex-gm.ts`
- Modify: `src/prompts/prompt-resolver.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/prompts/prompt-resolver.test.ts`
- Create: `systems/example-fantasy/0.2.0/prompts/en/session_opening.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/session_opening.md`

- [ ] **Step 1: Write the failing tests for optional lifecycle fragments and session-opening lifecycle runs**

Modify `tests/prompts/prompt-resolver.test.ts`:

```ts
it('loads optional lifecycle fragments when present and ignores them when absent', () => {
  const bundle = resolvePromptBundle({
    campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
    locale: 'en',
    modulePromptsRoot: new URL('../../systems/example-fantasy/0.2.0/prompts/', import.meta.url),
    defaultLocale: 'en',
    fragments: ['gm_contract'],
    optionalFragments: ['session_opening', 'session_wrap_up']
  });

  expect(bundle.gm_contract).toContain('You are the sole GM');
  expect(bundle.session_opening).toContain('Start the session');
  expect(bundle.session_wrap_up).toBeUndefined();
});
```

Modify `tests/gm/codex-gm.test.ts`:

```ts
it('runs lifecycle prompts without a player turn envelope', async () => {
  const dataDir = await createTempDir();
  const run = vi.fn(async () => ({ finalResponse: 'The embers wake as the watch begins.' }));
  const startThread = vi.fn(() => ({ run }));
  const createClient = vi.fn(() => ({ startThread }));
  const runtime = createCodexGmRuntime(subscriptionConfig, {
    campaignId: 'campaign-1',
    dataDir,
    sessionId: 'session-1',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  }, createClient);

  const text = await runtime.runLifecycle('Open the resumed session.', {
    lifecycleKind: 'session_opening',
    openingKind: 'resume',
    sessionId: 'session-1',
    playMode: 'solo',
    checkpointLabels: [],
    enginePolicy: baseContext.enginePolicy,
    policySummary: baseContext.policySummary,
    promptBundle: {
      ...baseContext.promptBundle,
      session_opening: 'Start the session with a short recap and clear next pressure.'
    },
    contextPacket: baseContext.contextPacket
  });

  expect(text).toBe('The embers wake as the watch begins.');
  expect(run).toHaveBeenCalledWith(expect.stringContaining('Lifecycle kind: session_opening'));
  expect(run).toHaveBeenCalledWith(expect.not.stringContaining('Player input:'));
  expect(run).toHaveBeenCalledWith(expect.stringContaining('"openingKind": "resume"'));
});
```

Modify `tests/app/live-session.test.ts`:

```ts
it('emits a GM-first session opening without creating a normal turn', async () => {
  const dataDir = await createTempDir();
  const session = createLiveSession(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      runNarration: async () => 'unused',
      runLifecycleNarration: async (_input, context) =>
        `Lifecycle: ${context.lifecycleKind}/${context.openingKind ?? 'none'}`
    }
  );

  const result = await session.runSessionOpening('resume');

  expect(result.output).toBe('Lifecycle: session_opening/resume');
  expect(session.listEvents(20)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'session_briefing_generated' })
    ])
  );
  expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
    expect.arrayContaining(['player_input', 'gm_response'])
  );
});
```

- [ ] **Step 2: Run the targeted lifecycle tests to verify they fail**

Run:

```bash
./node_modules/.bin/vitest run tests/prompts/prompt-resolver.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts --exclude '.worktrees/**'
```

Expected:

- FAIL because `optionalFragments` is unsupported
- FAIL because `GmRuntime.runLifecycle(...)` does not exist
- FAIL because `createLiveSession(...).runSessionOpening(...)` does not exist

- [ ] **Step 3: Implement the optional prompt fragments and lifecycle GM APIs**

Modify `src/gm/types.ts`:

```ts
type BaseGmContext = {
  sessionId: string;
  playMode: PlayMode;
  checkpointLabels: string[];
  contextPacket: ContextPacket;
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
  promptBundle: Record<string, string>;
};

export type GmRunContext = BaseGmContext & {
  turnId: string;
  policyVersionId: number;
};

export type GmLifecycleContext = BaseGmContext & {
  lifecycleKind: 'session_opening' | 'session_wrap_up';
  openingKind?: 'resume' | 'new_session';
};

export type GmRuntime = {
  runTurn: (input: string, context: GmRunContext) => Promise<string>;
  runLifecycle: (input: string, context: GmLifecycleContext) => Promise<string>;
};
```

Modify `src/prompts/prompt-resolver.ts`:

```ts
export function resolvePromptBundle(input: {
  campaignDir: URL;
  locale: string;
  modulePromptsRoot: URL;
  defaultLocale: string;
  fragments: string[];
  optionalFragments?: string[];
}) {
  const requiredEntries = input.fragments.map((fragment) => {
    const fileName = `${fragment}.md`;
    const value =
      readIfPresent(path.join(campaignDir, 'prompts', locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, input.defaultLocale, fileName));

    if (!value) {
      throw new Error(`Missing prompt fragment: ${fragment}`);
    }

    return [fragment, value] as const;
  });

  const optionalEntries = (input.optionalFragments ?? []).flatMap((fragment) => {
    const fileName = `${fragment}.md`;
    const value =
      readIfPresent(path.join(campaignDir, 'prompts', locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, locale, fileName)) ??
      readIfPresent(path.join(modulePromptsRoot, input.defaultLocale, fileName));

    return value ? ([[fragment, value]] as const) : [];
  });

  return Object.fromEntries([...requiredEntries, ...optionalEntries]);
}
```

Modify `src/gm/instructions.ts`:

```ts
export function buildGmLifecycleInstructions(context: GmLifecycleContext) {
  const lifecyclePrompt =
    context.lifecycleKind === 'session_opening'
      ? context.promptBundle.session_opening
      : context.promptBundle.session_wrap_up;
  const promptSections = [
    context.promptBundle.gm_contract,
    context.promptBundle.gm_narration,
    context.promptBundle.rules_rulings,
    lifecyclePrompt
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);

  return `
${buildGmContract()}

Lifecycle kind: ${context.lifecycleKind}
${context.openingKind ? `Opening kind: ${context.openingKind}` : ''}
Session play mode: ${context.playMode}

${promptSections.join('\n\n')}

Current session packet:
${JSON.stringify(context.contextPacket, null, 2)}
  `.trim();
}
```

Modify `src/gm/codex-gm.ts`:

```ts
import type { GmLifecycleContext, GmRunContext, GmRuntime } from './types.js';
import { buildGmContract, buildGmInstructions, buildGmLifecycleInstructions } from './instructions.js';

function buildGmLifecycleInput(input: string, context: GmLifecycleContext) {
  return `
${buildGmLifecycleInstructions(context)}

Lifecycle request:
${input}

Respond as the GM in plain text.
Keep the response immersive and concise enough for terminal play.
Use MCP tools before stating any durable state change or rule outcome.
  `.trim();
}

return {
  async runTurn(input: string, context: GmRunContext) {
    await ensureWorkspace(workspaceDir);
    await fs.writeFile(
      turnContextFile,
      JSON.stringify({
        turnId: context.turnId,
        policyVersionId: context.policyVersionId
      }),
      'utf8'
    );

    thread ??= client.startThread({
      networkAccessEnabled: false,
      sandboxMode: 'read-only',
      skipGitRepoCheck: true,
      workingDirectory: workspaceDir
    });

    const result = await thread.run(buildGmTurnInput(input, context));

    if (typeof result.finalResponse !== 'string' || result.finalResponse.trim() === '') {
      throw new Error('GM run completed without a text response');
    }

    return result.finalResponse;
  },
  async runLifecycle(input: string, context: GmLifecycleContext) {
    await ensureWorkspace(workspaceDir);
    await fs.rm(turnContextFile, { force: true });

    thread ??= client.startThread({
      networkAccessEnabled: false,
      sandboxMode: 'read-only',
      skipGitRepoCheck: true,
      workingDirectory: workspaceDir
    });

    const result = await thread.run(buildGmLifecycleInput(input, context));

    if (typeof result.finalResponse !== 'string' || result.finalResponse.trim() === '') {
      throw new Error('GM lifecycle run completed without a text response');
    }

    return result.finalResponse;
  }
};
```

Modify `src/app/bootstrap.ts`:

```ts
type LiveSessionOptions = {
  campaignId?: string;
  campaignName?: string;
  dataDir?: string;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
  generateDraft?: (input: { theme: string; playMode: PlayMode }) => Promise<{
    slug: string;
    title: string;
    synopsis: string;
  }>;
  playMode?: PlayMode;
  createGmRuntime?: (
    config: AppConfig,
    options: {
      campaignId: string;
      dataDir: string;
      sessionId: string;
      systemModuleId: string;
      systemModuleVersion: string;
    }
  ) => GmRuntime;
  runNarration?: (
    input: string,
    context: GmRunContext,
    helpers: TurnHelpers
  ) => Promise<string>;
  runLifecycleNarration?: (
    input: string,
    context: GmLifecycleContext,
    helpers: TurnHelpers
  ) => Promise<string>;
  sessionId?: string;
  sessionTitle?: string;
};

const runLifecycleNarration =
  options.runLifecycleNarration ??
  (async (input: string, context: GmLifecycleContext) => gmRuntime!.runLifecycle(input, context));

async function runSessionOpening(openingKind: 'resume' | 'new_session'): Promise<SessionInputResult> {
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  const runtimeResources = loadCurrentCampaignRuntimeResources();
  const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
  const party = listScopedCharacterSummaries();
  const output = await runLifecycleNarration(
    openingKind === 'resume'
      ? 'Reconnect to the already-open session and brief the player before their next move.'
      : 'Open the next session of the campaign and set the immediate situation.',
    {
      lifecycleKind: 'session_opening',
      openingKind,
      sessionId,
      playMode,
      checkpointLabels: listCheckpointLabels(eventLog, sessionId, 20),
      contextPacket: buildContextPacket({
        rules: [],
        scene,
        cadence: cadenceService.getCadenceState(),
        narrative: narrativeContextService.buildNarrativeContext({
          sceneRefIds: {
            npcIds: scene.activeNpcIds,
            locationId: scene.locationId
          },
          partyCharacterIds: party.map((summary) => summary.id),
          perCategoryLimit: NARRATIVE_CONTEXT_CATEGORY_LIMIT
        }),
        party,
        recap: session.recap,
        dialogue: listRecentDialogue(eventLog, sessionId, 8),
        enginePolicy: runtimeResources.enginePolicy,
        policySummary: runtimeResources.policySummary
      }),
      enginePolicy: runtimeResources.enginePolicy,
      policySummary: runtimeResources.policySummary,
      promptBundle: resolvePromptBundle({
        campaignDir: toDirectoryUrl(campaignDir),
        locale: runtimeResources.policy.engine.locale,
        modulePromptsRoot: toDirectoryUrl(runtimeResources.system.promptsRoot),
        defaultLocale: runtimeResources.system.defaultLocale,
        fragments: DEFAULT_PROMPT_FRAGMENTS,
        optionalFragments: ['session_opening', 'session_wrap_up']
      })
    },
    { registry }
  );

  eventLog.append(sessionId, 'session_briefing_generated', {
    openingKind,
    text: output
  });

  return { output };
}

return {
  dataFile,
  handleInput,
  runSessionOpening,
  listEvents(limit = 50) {
    return eventLog.listRecent(sessionId, limit).reverse();
  },
  model: config.model,
  sessionId
};
```

Create `systems/example-fantasy/0.2.0/prompts/en/session_opening.md`:

```md
Start the session with a short recap, name the immediate pressure, and end on a clear invitation for the player's next move.
```

Create `systems/example-fantasy/0.2.0/prompts/pl/session_opening.md`:

```md
Rozpocznij sesje krotkim przypomnieniem, nazwij najblizsze zagrozenie i zakoncz jasnym pytaniem o nastepny ruch gracza.
```

- [ ] **Step 4: Run the targeted lifecycle tests to verify they pass**

Run:

```bash
./node_modules/.bin/vitest run tests/prompts/prompt-resolver.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts --exclude '.worktrees/**'
```

Expected:

- PASS for prompt resolver optional lifecycle fragments
- PASS for GM lifecycle instructions
- PASS for session-opening lifecycle events outside normal turns

- [ ] **Step 5: Commit the GM-first session opening support**

Run:

```bash
git add src/app/bootstrap.ts src/gm/types.ts src/gm/instructions.ts src/gm/codex-gm.ts src/prompts/prompt-resolver.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts tests/prompts/prompt-resolver.test.ts systems/example-fantasy/0.2.0/prompts/en/session_opening.md systems/example-fantasy/0.2.0/prompts/pl/session_opening.md
git commit -m "feat: add gm session opening lifecycle"
```

Expected:

- a clean commit containing the lifecycle GM opening path

## Task 5: Add `/campaign resume` And `/campaign end-session` With Wrap-Up And Durable Session Closure

**Files:**
- Modify: `src/app/shell.ts`
- Modify: `src/app/bootstrap.ts`
- Create: `systems/example-fantasy/0.2.0/prompts/en/session_wrap_up.md`
- Create: `systems/example-fantasy/0.2.0/prompts/pl/session_wrap_up.md`
- Modify: `tests/app/shell.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing tests for resume reuse/new-session creation and end-session closure**

Modify `tests/app/shell.test.ts`:

```ts
it('resumes an open session or creates a new one after closure', async () => {
  const dataDir = await createTempDir();
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);
  const campaigns = createCampaignRepository(db);
  const shell = createCliShell(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      generateDraft: async ({ theme }) => ({
        slug: 'storm-frontier',
        title: 'Storm Frontier',
        synopsis: `Built from ${theme}.`
      }),
      runNarration: async () => 'unused',
      runLifecycleNarration: async (_input, context) =>
        context.lifecycleKind === 'session_wrap_up'
          ? 'Wrap-up: The camp settles and the spoils are counted.'
          : `Opening: ${context.openingKind}`
    }
  );

  await shell.handleInput('/campaign create');
  await shell.handleInput('example-fantasy@0.2.0');
  await shell.handleInput('Ashfall');
  await shell.handleInput('solo');
  await shell.handleInput('/character import apprentice-scout');

  const campaignId = campaigns.list()[0]?.id;
  if (!campaignId) {
    throw new Error('Expected a persisted campaign id');
  }

  await expect(shell.handleInput('/campaign end-session')).resolves.toEqual({
    output: expect.stringContaining('Session ended.')
  });

  const resumed = await shell.handleInput(`/campaign resume ${campaignId}`);
  expect(resumed.output).toContain('Opening: new_session');
  await expect(shell.handleInput('/campaign draft storm frontier')).resolves.toEqual({
    output: expect.stringContaining('Campaign drafted: Storm Frontier')
  });
});

it('closes the session even when GM wrap-up generation fails', async () => {
  const dataDir = await createTempDir();
  const shell = createCliShell(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      runNarration: async () => 'unused',
      runLifecycleNarration: async (_input, context) => {
        if (context.lifecycleKind === 'session_wrap_up') {
          throw new Error('wrap-up failed');
        }

        return 'Opening: resume';
      }
    }
  );

  await shell.handleInput('/campaign create');
  await shell.handleInput('example-fantasy@0.2.0');
  await shell.handleInput('Ashfall');
  await shell.handleInput('solo');
  await shell.handleInput('/character import apprentice-scout');

  const end = await shell.handleInput('/campaign end-session');

  expect(end.output).toContain('wrap-up failed');
  expect(end.output).toContain('Session ended.');
  await expect(shell.handleInput('/campaign status')).resolves.toEqual({
    output: expect.stringContaining('Session: none')
  });
});
```

Modify `tests/app/live-session.test.ts`:

```ts
it('emits wrap-up lifecycle events and does not create a normal turn for wrap-up', async () => {
  const dataDir = await createTempDir();
  const session = createLiveSession(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      runNarration: async () => 'unused',
      runLifecycleNarration: async () => 'Wrap-up complete.'
    }
  );

  const result = await session.runSessionWrapUp();

  expect(result.output).toBe('Wrap-up complete.');
  expect(session.listEvents(20)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'session_wrap_up_started' }),
      expect.objectContaining({ kind: 'session_wrap_up_completed' })
    ])
  );
  expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
    expect.arrayContaining(['player_input', 'gm_response'])
  );
});
```

- [ ] **Step 2: Run the resume/end-session tests to verify they fail**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts tests/app/live-session.test.ts --exclude '.worktrees/**'
```

Expected:

- FAIL because `/campaign resume` and `/campaign end-session` are not implemented in the shell
- FAIL because `createLiveSession(...).runSessionWrapUp()` does not exist

- [ ] **Step 3: Implement resume, wrap-up, and durable close semantics**

Modify `src/app/bootstrap.ts`:

```ts
async function runSessionWrapUp(): Promise<SessionInputResult> {
  eventLog.append(sessionId, 'session_wrap_up_started', {});

  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  const runtimeResources = loadCurrentCampaignRuntimeResources();
  const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
  const party = listScopedCharacterSummaries();

  try {
    const output = await runLifecycleNarration(
      'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.',
      {
        lifecycleKind: 'session_wrap_up',
        sessionId,
        playMode,
        checkpointLabels: listCheckpointLabels(eventLog, sessionId, 20),
        contextPacket: buildContextPacket({
          rules: [],
          scene,
          cadence: cadenceService.getCadenceState(),
          narrative: narrativeContextService.buildNarrativeContext({
            sceneRefIds: {
              npcIds: scene.activeNpcIds,
              locationId: scene.locationId
            },
            partyCharacterIds: party.map((summary) => summary.id),
            perCategoryLimit: NARRATIVE_CONTEXT_CATEGORY_LIMIT
          }),
          party,
          recap: session.recap,
          dialogue: listRecentDialogue(eventLog, sessionId, 8),
          enginePolicy: runtimeResources.enginePolicy,
          policySummary: runtimeResources.policySummary
        }),
        enginePolicy: runtimeResources.enginePolicy,
        policySummary: runtimeResources.policySummary,
        promptBundle: resolvePromptBundle({
          campaignDir: toDirectoryUrl(campaignDir),
          locale: runtimeResources.policy.engine.locale,
          modulePromptsRoot: toDirectoryUrl(runtimeResources.system.promptsRoot),
          defaultLocale: runtimeResources.system.defaultLocale,
          fragments: DEFAULT_PROMPT_FRAGMENTS,
          optionalFragments: ['session_opening', 'session_wrap_up']
        })
      },
      { registry }
    );

    eventLog.append(sessionId, 'session_wrap_up_completed', { text: output });
    return { output };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    eventLog.append(sessionId, 'session_wrap_up_failed', { message });
    throw error;
  }
}

return {
  dataFile,
  handleInput,
  runSessionOpening,
  runSessionWrapUp,
  listEvents(limit = 50) {
    return eventLog.listRecent(sessionId, limit).reverse();
  },
  model: config.model,
  sessionId
};
```

Modify `src/app/shell.ts`:

```ts
type ShellOptions = {
  generateCharacterSuggestion?: LiveSessionOptions['generateCharacterSuggestion'];
  generateDraft?: LiveSessionOptions['generateDraft'];
  runNarration?: LiveSessionOptions['runNarration'];
  runLifecycleNarration?: LiveSessionOptions['runLifecycleNarration'];
};

async function attachToCampaignSession(campaignId: string, openingKind: 'resume' | 'new_session') {
  const openSession = sessions.getLatestOpenByCampaign(campaignId);
  const sessionId =
    openSession?.id ??
    sessions.create({
      campaignId,
      title: openSession ? openSession.title : 'Session'
    });

  state.activeCampaignId = campaignId;
  state.activeSessionId = sessionId;
  state.attachedSession = createLiveSession(env, {
    campaignId,
    dataDir,
    sessionId,
    runNarration: options.runNarration,
    runLifecycleNarration: options.runLifecycleNarration,
    generateCharacterSuggestion: options.generateCharacterSuggestion,
    generateDraft: options.generateDraft
  });

  return state.attachedSession.runSessionOpening(openSession ? 'resume' : openingKind);
}

if (command?.name === 'campaign') {
  const [action, ...rest] = command.args;

  if (action === 'resume') {
    const campaignId = rest[0];
    if (!campaignId) {
      return { output: 'Usage: /campaign resume <campaign-id>' };
    }

    const services = createCampaignServices({
      dataDir,
      campaignId,
      generateCharacterSuggestion: options.generateCharacterSuggestion
    });

    if (services.listPlayableCharacters().length === 0) {
      onboarding = {
        kind: 'campaign_create',
        step: 'character',
        campaignId,
        campaignName: services.campaign.name,
        playMode: services.campaign.playMode,
        services,
        activeDraft: null
      };

      return {
        output:
          'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.'
      };
    }

    return attachToCampaignSession(campaignId, 'new_session');
  }

  if (action === 'end-session') {
    if (!state.attachedSession || !state.activeSessionId) {
      return { output: 'No active session.' };
    }

    let wrapUpOutput = '';

    try {
      wrapUpOutput = (await state.attachedSession.runSessionWrapUp()).output;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      wrapUpOutput = `GM wrap-up failed: ${message}`;
    }

    sessions.close(state.activeSessionId);
    state.activeSessionId = null;
    state.attachedSession = null;

    return {
      output: `${wrapUpOutput}\n\nSession ended.`.trim()
    };
  }

  if (action === 'draft') {
    if (!state.activeCampaignId) {
      return { output: 'No active campaign. Use /campaign resume <campaign-id> first.' };
    }

    const theme = rest.join(' ').trim();

    if (!theme) {
      return { output: 'Usage: /campaign draft <theme>' };
    }

    const activeCampaign = campaigns.get(state.activeCampaignId);

    if (!activeCampaign) {
      throw new Error(`Missing campaign: ${state.activeCampaignId}`);
    }

    const studio = createLocalStudio(env, {
      campaignId: state.activeCampaignId,
      campaignName: activeCampaign.name,
      dataDir,
      generateDraft: options.generateDraft,
      playMode: activeCampaign.playMode
    });
    const result = await studio.generateCampaign({
      rootDir: path.join(dataDir, 'campaigns', state.activeCampaignId),
      theme,
      playMode: activeCampaign.playMode
    });

    return { output: `Campaign drafted: ${result.title}` };
  }
}
```

Create `systems/example-fantasy/0.2.0/prompts/en/session_wrap_up.md`:

```md
Close the session with a concise recap, note unresolved pressure, and only apply durable changes through tools.
```

Create `systems/example-fantasy/0.2.0/prompts/pl/session_wrap_up.md`:

```md
Zakoncz sesje krotkim podsumowaniem, nazwij nierozwiazane napiecia i wprowadzaj trwale zmiany tylko przez narzedzia.
```

- [ ] **Step 4: Run the resume/end-session tests to verify they pass**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts tests/app/live-session.test.ts --exclude '.worktrees/**'
```

Expected:

- PASS for session reuse/new-session behavior
- PASS for wrap-up success and failure closure semantics
- PASS for wrap-up lifecycle event coverage

- [ ] **Step 5: Commit the session close lifecycle**

Run:

```bash
git add src/app/shell.ts src/app/bootstrap.ts tests/app/shell.test.ts tests/app/live-session.test.ts systems/example-fantasy/0.2.0/prompts/en/session_wrap_up.md systems/example-fantasy/0.2.0/prompts/pl/session_wrap_up.md
git commit -m "feat: add campaign session wrap-up flow"
```

Expected:

- a clean commit containing resume/end-session lifecycle behavior

## Task 6: Refresh Operator Docs And Run Full Verification

**Files:**
- Modify: `README.md`
- Modify: `docs/current-state.md`

- [ ] **Step 1: Write the failing doc assertions by updating the command lists in the docs**

Modify `README.md` command section to replace the old live-REPL list:

```md
In the live REPL:

- `/systems` lists installed system modules
- `/campaign` shows campaign subcommands and current shell state
- `/campaign list` shows saved campaigns
- `/campaign create` starts guided campaign creation
- `/campaign resume <campaign-id>` resumes the open session or creates a new one
- `/campaign end-session` ends the active session
- `/campaign status` shows the active campaign/session
- `/campaign draft <theme>` generates a campaign seed inside the selected campaign
```

Modify `docs/current-state.md` operator commands section to match:

```md
In the live REPL, the app currently supports:

- `/systems`
- `/campaign`
- `/campaign list`
- `/campaign create`
- `/campaign resume <campaign-id>`
- `/campaign end-session`
- `/campaign status`
- `/campaign draft <theme>`
- `/character ...`
- `/rules <query>`
- `/checkpoint <label>`
- `/policy show`
- `/policy diff`
- `/policy set`
- `/policy activate`
- `/audit`
- `/explain-turn <turn-id|latest>`
- `/quit`
```

- [ ] **Step 2: Run the focused integration tests to make sure the full operator flow is green before full-suite verification**

Run:

```bash
./node_modules/.bin/vitest run tests/app/shell.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts tests/prompts/prompt-resolver.test.ts tests/db/game-db.test.ts --exclude '.worktrees/**'
```

Expected:

- PASS for the shell, lifecycle, prompt, GM, and repository slices added in this plan

- [ ] **Step 3: Run the required repo verification commands**

Run:

```bash
npm run check
npm test
```

Expected:

- both commands exit successfully
- no regression failures outside the new lifecycle flow

- [ ] **Step 4: Commit the docs and verification pass**

Run:

```bash
git add README.md docs/current-state.md
git commit -m "docs: refresh campaign shell workflow"
```

Expected:

- a final docs commit after the implementation is already green

## Self-Review

### Spec coverage

This plan covers:

- unattached startup shell
- `/systems`
- `/campaign` help/list/status/create/resume/end-session/draft surface
- one-open-session-per-campaign persistence
- zero-character gating
- GM-first session opening
- GM-guided session wrap-up
- runtime-owned session closure
- prompt-fragment support for lifecycle prompts
- README/current-state refresh

### Placeholder scan

There are no `TODO`, `TBD`, “implement later”, or “similar to previous task” placeholders in the task steps. Every task names exact files, test commands, and commit commands.

### Type consistency

The plan keeps one consistent runtime split:

- `createCliShell(...)` owns process-local shell state
- `createLiveSession(...)` remains the attached-session runtime
- `GmRuntime` grows `runLifecycle(...)`
- `SessionRepository` owns `status`, `closedAt`, `listByCampaign`, `getLatestOpenByCampaign`, and `close`
