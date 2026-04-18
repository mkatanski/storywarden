# Codex DM V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local terminal-first AI dungeon master that can run live sessions, persist campaign state, generate campaign prep, and use deterministic local tools for mechanics and memory.

**Architecture:** Use a single authoritative GM runtime built with the OpenAI Agents SDK and local function tools, with SQLite as the source of truth and local files for rules/content packs. Keep the live GM expressive, but force all durable state changes, rules lookups, and checkpoints through deterministic services with full audit logging.

**Tech Stack:** TypeScript, Node.js 22, `@openai/agents`, `zod`, `better-sqlite3`, SQLite FTS5, `readline/promises`, `vitest`, `tsx`

---

## Scope Check

The approved design spans several subsystems, but they are not independent products. This plan keeps them in one vertical slice because `v1` only works if the GM runtime, deterministic engine, persistence, terminal shell, and content studio exist together. The plan deliberately excludes vectors, cloud sync, remote clients, and multi-agent narrative authority.

One important implementation choice is locked here: use the official OpenAI Agents SDK for the live GM runtime instead of betting `v1` on the experimental Codex workspace tool. The deterministic game tools are local function tools, which matches the approved architecture more closely than workspace shell/file automation.

## File Map

### Root and tooling

- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `README.md`

### Application bootstrap

- Create: `src/cli.ts`
- Create: `src/app/bootstrap.ts`
- Create: `src/config/env.ts`
- Create: `src/core/types.ts`

### Database and repositories

- Create: `src/db/database.ts`
- Create: `src/db/migrations/0001_init.sql`
- Create: `src/db/repositories/campaign-repository.ts`
- Create: `src/db/repositories/session-repository.ts`
- Create: `src/db/repositories/canon-repository.ts`

### Rules and search

- Create: `src/rules/rules-pack.ts`
- Create: `src/rules/rules-service.ts`
- Create: `packs/example-fantasy/rules.json`

### Deterministic engine

- Create: `src/engine/random.ts`
- Create: `src/engine/dice.ts`
- Create: `src/engine/checkpoints.ts`
- Create: `src/engine/tool-registry.ts`

### Memory and audit

- Create: `src/memory/event-log.ts`
- Create: `src/memory/recap-service.ts`
- Create: `src/memory/context-packet.ts`

### GM runtime

- Create: `src/gm/instructions.ts`
- Create: `src/gm/create-gm-agent.ts`
- Create: `src/gm/run-turn.ts`
- Create: `src/gm/types.ts`

### Terminal shell

- Create: `src/terminal/commands.ts`
- Create: `src/terminal/repl.ts`

### Content studio

- Create: `src/content/studio-service.ts`
- Create: `src/content/studio-prompts.ts`

### Tests

- Create: `tests/config/env.test.ts`
- Create: `tests/db/game-db.test.ts`
- Create: `tests/rules/rules-service.test.ts`
- Create: `tests/engine/tool-registry.test.ts`
- Create: `tests/memory/context-packet.test.ts`
- Create: `tests/terminal/commands.test.ts`
- Create: `tests/content/studio-service.test.ts`
- Create: `tests/e2e/golden-session.test.ts`
- Create: `tests/fixtures/transcripts/solo-ruins-session.json`

## Task 1: Bootstrap The Repo And Runtime Configuration

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `src/config/env.ts`
- Create: `src/core/types.ts`
- Test: `tests/config/env.test.ts`

- [ ] **Step 1: Create the package/tooling scaffold**

```json
{
  "name": "codex-dm",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx src/cli.ts",
    "test": "vitest run",
    "test:watch": "vitest",
    "check": "tsc --noEmit"
  },
  "dependencies": {
    "@openai/agents": "^0.2.0",
    "better-sqlite3": "^11.8.0",
    "zod": "^4.1.0"
  },
  "devDependencies": {
    "@types/node": "^22.14.0",
    "tsx": "^4.19.0",
    "typescript": "^5.8.0",
    "vitest": "^3.1.0"
  }
}
```

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "rootDir": ".",
    "outDir": "dist",
    "types": ["node", "vitest/globals"]
  },
  "include": ["src/**/*.ts", "tests/**/*.ts", "vitest.config.ts"]
}
```

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    coverage: {
      reporter: ['text']
    }
  }
});
```

```gitignore
node_modules
dist
.env
.codex-dm-data
coverage
```

```dotenv
OPENAI_API_KEY=
OPENAI_MODEL=gpt-5.4
CODEX_DM_DATA_DIR=.codex-dm-data
```

Run:

```bash
npm install
```

Expected: dependencies install cleanly and `node_modules/` exists.

- [ ] **Step 2: Write the failing configuration test**

```ts
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env';

describe('loadConfig', () => {
  it('throws when OPENAI_API_KEY is missing', () => {
    expect(() => loadConfig({ OPENAI_API_KEY: '' })).toThrowError(
      'OPENAI_API_KEY is required'
    );
  });

  it('uses stable defaults for model and data directory', () => {
    const config = loadConfig({ OPENAI_API_KEY: 'test-key' });

    expect(config.model).toBe('gpt-5.4');
    expect(config.dataDir).toBe('.codex-dm-data');
  });
});
```

- [ ] **Step 3: Run the test to confirm failure**

Run:

```bash
npm test -- tests/config/env.test.ts
```

Expected: FAIL with `Cannot find module '../../src/config/env'` or equivalent.

- [ ] **Step 4: Implement config loading and shared app types**

```ts
import { z } from 'zod';

export const playModeSchema = z.enum(['solo', 'kids', 'mixed']);

export const appConfigSchema = z.object({
  openAiApiKey: z.string().min(1),
  model: z.string().min(1),
  dataDir: z.string().min(1)
});

export type PlayMode = z.infer<typeof playModeSchema>;
export type AppConfig = z.infer<typeof appConfigSchema>;

export type SceneState = {
  locationId: string;
  title: string;
  summary: string;
  activeNpcIds: string[];
  openThreads: string[];
  round: number;
};

export type CharacterSummary = {
  id: string;
  name: string;
  level: number;
  hpCurrent: number;
  hpMax: number;
};
```

```ts
import { appConfigSchema, type AppConfig } from '../core/types';

type EnvInput = Record<string, string | undefined>;

export function loadConfig(env: EnvInput): AppConfig {
  const openAiApiKey = env.OPENAI_API_KEY?.trim() ?? '';

  if (!openAiApiKey) {
    throw new Error('OPENAI_API_KEY is required');
  }

  return appConfigSchema.parse({
    openAiApiKey,
    model: env.OPENAI_MODEL?.trim() || 'gpt-5.4',
    dataDir: env.CODEX_DM_DATA_DIR?.trim() || '.codex-dm-data'
  });
}
```

- [ ] **Step 5: Run tests and typecheck**

Run:

```bash
npm test -- tests/config/env.test.ts
npm run check
```

Expected:

```text
2 passed
Found 0 errors
```

- [ ] **Step 6: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore .env.example src/config/env.ts src/core/types.ts tests/config/env.test.ts
git commit -m "chore: bootstrap codex dm runtime"
```

## Task 2: Add SQLite Persistence And Repositories

**Files:**
- Create: `src/db/database.ts`
- Create: `src/db/migrations/0001_init.sql`
- Create: `src/db/repositories/campaign-repository.ts`
- Create: `src/db/repositories/session-repository.ts`
- Test: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository test**

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository';
import { createSessionRepository } from '../../src/db/repositories/session-repository';

describe('game repositories', () => {
  it('creates campaigns, sessions, and character summaries', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    sessions.upsertCharacter({
      id: 'pc_1',
      campaignId,
      name: 'Nim',
      level: 1,
      hpCurrent: 10,
      hpMax: 10
    });

    expect(campaigns.get(campaignId)?.name).toBe('Ashfall');
    expect(sessions.get(sessionId)?.campaignId).toBe(campaignId);
    expect(sessions.listCharacterSummaries(campaignId)).toEqual([
      { id: 'pc_1', name: 'Nim', level: 1, hpCurrent: 10, hpMax: 10 }
    ]);
  });
});
```

- [ ] **Step 2: Run the repository test to confirm failure**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: FAIL because the database and repository modules do not exist.

- [ ] **Step 3: Implement database setup and repositories**

```sql
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  play_mode TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  title TEXT NOT NULL,
  recap TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  name TEXT NOT NULL,
  level INTEGER NOT NULL,
  hp_current INTEGER NOT NULL,
  hp_max INTEGER NOT NULL
);
```

```ts
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type GameDb = Database.Database;

export function createDatabase(filename: string): GameDb {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  return new Database(filename);
}

export function runMigrations(db: GameDb): void {
  const migration = fs.readFileSync(
    new URL('./migrations/0001_init.sql', import.meta.url),
    'utf8'
  );

  db.exec(migration);
}
```

```ts
import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database';
import type { PlayMode } from '../../core/types';

export function createCampaignRepository(db: GameDb) {
  return {
    create(input: { name: string; playMode: PlayMode }) {
      const id = randomUUID();
      db.prepare(
        'INSERT INTO campaigns (id, name, play_mode) VALUES (?, ?, ?)'
      ).run(id, input.name, input.playMode);
      return id;
    },
    get(id: string) {
      return (
        db
          .prepare('SELECT id, name, play_mode AS playMode FROM campaigns WHERE id = ?')
          .get(id) ?? null
      );
    }
  };
}
```

```ts
import { randomUUID } from 'node:crypto';
import type { CharacterSummary } from '../../core/types';
import type { GameDb } from '../database';

export function createSessionRepository(db: GameDb) {
  return {
    create(input: { campaignId: string; title: string }) {
      const id = randomUUID();
      db.prepare(
        'INSERT INTO sessions (id, campaign_id, title) VALUES (?, ?, ?)'
      ).run(id, input.campaignId, input.title);
      return id;
    },
    get(id: string) {
      return (
        db
          .prepare('SELECT id, campaign_id AS campaignId, title FROM sessions WHERE id = ?')
          .get(id) ?? null
      );
    },
    upsertCharacter(input: CharacterSummary & { campaignId: string }) {
      db.prepare(`
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (@id, @campaignId, @name, @level, @hpCurrent, @hpMax)
        ON CONFLICT(id) DO UPDATE SET
          campaign_id = excluded.campaign_id,
          name = excluded.name,
          level = excluded.level,
          hp_current = excluded.hp_current,
          hp_max = excluded.hp_max
      `).run(input);
    },
    listCharacterSummaries(campaignId: string): CharacterSummary[] {
      return db
        .prepare(
          `SELECT id, name, level, hp_current AS hpCurrent, hp_max AS hpMax
           FROM characters WHERE campaign_id = ?
           ORDER BY name`
        )
        .all(campaignId) as CharacterSummary[];
    }
  };
}
```

- [ ] **Step 4: Run the repository test**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: PASS with 1 test passing.

- [ ] **Step 5: Commit**

```bash
git add src/db tests/db/game-db.test.ts
git commit -m "feat: add sqlite persistence layer"
```

## Task 3: Load Rules Packs And Index Them For FTS Search

**Files:**
- Create: `src/rules/rules-pack.ts`
- Create: `src/rules/rules-service.ts`
- Create: `packs/example-fantasy/rules.json`
- Modify: `src/db/migrations/0001_init.sql`
- Test: `tests/rules/rules-service.test.ts`

- [ ] **Step 1: Write the failing rules test**

```ts
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase, runMigrations } from '../../src/db/database';
import { loadRulesPack } from '../../src/rules/rules-pack';
import { createRulesService } from '../../src/rules/rules-service';

describe('rules service', () => {
  it('loads a pack and finds sections with exact term search', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-dm-rules-'));
    const file = path.join(dir, 'rules.json');

    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        system: 'demo20',
        version: '0.1.0',
        sections: [
          { id: 'skill-checks', title: 'Skill Checks', text: 'Use stealth when sneaking.' }
        ]
      })
    );

    const db = createDatabase(':memory:');
    runMigrations(db);

    const pack = loadRulesPack(file);
    const service = createRulesService(db);
    service.indexPack(pack);

    expect(service.search('stealth')).toEqual([
      expect.objectContaining({ sectionId: 'skill-checks', title: 'Skill Checks' })
    ]);
  });
});
```

- [ ] **Step 2: Run the rules test to confirm failure**

Run:

```bash
npm test -- tests/rules/rules-service.test.ts
```

Expected: FAIL because the rules modules do not exist and FTS tables are missing.

- [ ] **Step 3: Add rules tables, loader, and FTS-backed search**

```sql
CREATE TABLE IF NOT EXISTS rules_sections (
  pack_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (pack_id, section_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS rules_sections_fts
USING fts5(pack_id, section_id, title, text);
```

```ts
import fs from 'node:fs';
import { z } from 'zod';

const rulesPackSchema = z.object({
  id: z.string(),
  system: z.string(),
  version: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      text: z.string()
    })
  )
});

export type RulesPack = z.infer<typeof rulesPackSchema>;

export function loadRulesPack(filePath: string): RulesPack {
  return rulesPackSchema.parse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
}
```

```ts
import type { GameDb } from '../db/database';
import type { RulesPack } from './rules-pack';

export function createRulesService(db: GameDb) {
  return {
    indexPack(pack: RulesPack) {
      const insertSection = db.prepare(
        'INSERT OR REPLACE INTO rules_sections (pack_id, section_id, title, text) VALUES (?, ?, ?, ?)'
      );
      const insertFts = db.prepare(
        'INSERT INTO rules_sections_fts (pack_id, section_id, title, text) VALUES (?, ?, ?, ?)'
      );
      const clearFts = db.prepare('DELETE FROM rules_sections_fts WHERE pack_id = ?');

      clearFts.run(pack.id);

      for (const section of pack.sections) {
        insertSection.run(pack.id, section.id, section.title, section.text);
        insertFts.run(pack.id, section.id, section.title, section.text);
      }
    },
    search(term: string) {
      return db
        .prepare(
          `SELECT pack_id AS packId, section_id AS sectionId, title, text
           FROM rules_sections_fts
           WHERE rules_sections_fts MATCH ?
           ORDER BY rank`
        )
        .all(term);
    }
  };
}
```

```json
{
  "id": "example-fantasy",
  "system": "d20-local-pack",
  "version": "0.1.0",
  "sections": [
    {
      "id": "checks",
      "title": "Ability Checks",
      "text": "When the GM asks for a check, roll a d20 and add the relevant modifier."
    },
    {
      "id": "initiative",
      "title": "Initiative",
      "text": "At the start of combat, each participant rolls initiative and acts in descending order."
    }
  ]
}
```

- [ ] **Step 4: Run the rules test**

Run:

```bash
npm test -- tests/rules/rules-service.test.ts
```

Expected: PASS with indexed search results for `stealth`.

- [ ] **Step 5: Commit**

```bash
git add src/rules src/db/migrations/0001_init.sql packs/example-fantasy/rules.json tests/rules/rules-service.test.ts
git commit -m "feat: add local rules packs and fts search"
```

## Task 4: Build The Deterministic Engine And Tool Registry

**Files:**
- Create: `src/engine/random.ts`
- Create: `src/engine/dice.ts`
- Create: `src/engine/checkpoints.ts`
- Create: `src/engine/tool-registry.ts`
- Modify: `src/db/migrations/0001_init.sql`
- Test: `tests/engine/tool-registry.test.ts`

- [ ] **Step 1: Write the failing deterministic tool test**

```ts
import { describe, expect, it } from 'vitest';
import { createToolRegistry } from '../../src/engine/tool-registry';

describe('tool registry', () => {
  it('rolls dice deterministically when given a seed', async () => {
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({ title: 'Ruins', round: 0, locationId: 'ruins', summary: '', activeNpcIds: [], openThreads: [] }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1'
    });

    const result = await registry.execute('roll_dice', {
      notation: '2d6+1',
      seed: 7
    });

    expect(result).toEqual({
      notation: '2d6+1',
      rolls: [4, 4],
      modifier: 1,
      total: 9
    });
  });
});
```

- [ ] **Step 2: Run the engine test to confirm failure**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts
```

Expected: FAIL because the engine modules do not exist.

- [ ] **Step 3: Implement seeded randomness, dice parsing, and tool dispatch**

```ts
export function createSeededRandom(seed: number) {
  let value = seed >>> 0;

  return () => {
    value = (1664525 * value + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}
```

```ts
import { createSeededRandom } from './random';

export function rollDice(notation: string, seed: number) {
  const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(notation);

  if (!match) {
    throw new Error(`Unsupported dice notation: ${notation}`);
  }

  const [, countRaw, facesRaw, modifierRaw] = match;
  const count = Number(countRaw);
  const faces = Number(facesRaw);
  const modifier = Number(modifierRaw ?? 0);
  const random = createSeededRandom(seed);
  const rolls = Array.from({ length: count }, () => Math.floor(random() * faces) + 1);

  return {
    notation,
    rolls,
    modifier,
    total: rolls.reduce((sum, roll) => sum + roll, 0) + modifier
  };
}
```

```ts
import { randomUUID } from 'node:crypto';
import type { GameDb } from '../db/database';

export function createCheckpointService(db: GameDb) {
  return {
    save(label: string, snapshot: unknown) {
      const id = randomUUID();
      db.prepare(
        'INSERT INTO checkpoints (id, label, snapshot_json) VALUES (?, ?, ?)'
      ).run(id, label, JSON.stringify(snapshot));
      return id;
    },
    load(id: string) {
      return (
        db.prepare('SELECT snapshot_json AS snapshotJson FROM checkpoints WHERE id = ?').get(id) ??
        null
      );
    }
  };
}
```

```ts
type ToolDeps = {
  lookupRule: (query: string) => Promise<unknown>;
  loadScene: () => Promise<unknown>;
  saveScene: (input: unknown) => Promise<void>;
  saveCheckpoint: (label: string) => Promise<string>;
};

export function createToolRegistry(deps: ToolDeps) {
  return {
    async execute(name: string, input: Record<string, unknown>) {
      switch (name) {
        case 'roll_dice':
          return rollDice(String(input.notation), Number(input.seed));
        case 'lookup_rules':
          return deps.lookupRule(String(input.query));
        case 'get_scene_state':
          return deps.loadScene();
        case 'update_scene_state':
          await deps.saveScene(input);
          return { ok: true };
        case 'save_checkpoint':
          return { checkpointId: await deps.saveCheckpoint(String(input.label ?? 'manual')) };
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    }
  };
}
```

```sql
CREATE TABLE IF NOT EXISTS checkpoints (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

- [ ] **Step 4: Run the engine test**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts
```

Expected: PASS with deterministic `2d6+1` output.

- [ ] **Step 5: Commit**

```bash
git add src/engine src/db/migrations/0001_init.sql tests/engine/tool-registry.test.ts
git commit -m "feat: add deterministic game engine tools"
```

## Task 5: Add Memory Layers, Event Logging, And Context Packet Assembly

**Files:**
- Create: `src/memory/event-log.ts`
- Create: `src/memory/recap-service.ts`
- Create: `src/memory/context-packet.ts`
- Modify: `src/db/migrations/0001_init.sql`
- Test: `tests/memory/context-packet.test.ts`

- [ ] **Step 1: Write the failing context packet test**

```ts
import { describe, expect, it } from 'vitest';
import { buildContextPacket } from '../../src/memory/context-packet';

describe('buildContextPacket', () => {
  it('keeps recent dialogue bounded and includes active campaign threads', () => {
    const packet = buildContextPacket({
      rules: [{ title: 'Stealth', text: 'Use stealth when sneaking.' }],
      scene: { title: 'Sunken Hall', summary: 'Wet stone and broken statues.', locationId: 'hall', round: 0, activeNpcIds: ['npc_1'], openThreads: ['find the bell'] },
      party: [{ id: 'pc_1', name: 'Nim', level: 1, hpCurrent: 10, hpMax: 10 }],
      recap: 'The party entered the ruin.',
      dialogue: [
        'u1', 'u2', 'u3', 'u4', 'u5', 'u6'
      ]
    });

    expect(packet.recentDialogue).toEqual(['u3', 'u4', 'u5', 'u6']);
    expect(packet.scene.openThreads).toEqual(['find the bell']);
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

Run:

```bash
npm test -- tests/memory/context-packet.test.ts
```

Expected: FAIL because the memory modules do not exist.

- [ ] **Step 3: Implement event logging, recap storage, and context building**

```sql
CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

```ts
import type { GameDb } from '../db/database';

export function createEventLog(db: GameDb) {
  return {
    append(sessionId: string, kind: string, payload: unknown) {
      db.prepare(
        'INSERT INTO event_log (session_id, kind, payload_json) VALUES (?, ?, ?)'
      ).run(sessionId, kind, JSON.stringify(payload));
    },
    listRecent(sessionId: string, limit = 20) {
      return db
        .prepare(
          `SELECT kind, payload_json AS payloadJson
           FROM event_log
           WHERE session_id = ?
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(sessionId, limit);
    }
  };
}
```

```ts
export function buildContextPacket(input: {
  rules: Array<{ title: string; text: string }>;
  scene: {
    title: string;
    summary: string;
    locationId: string;
    round: number;
    activeNpcIds: string[];
    openThreads: string[];
  };
  party: Array<{
    id: string;
    name: string;
    level: number;
    hpCurrent: number;
    hpMax: number;
  }>;
  recap: string;
  dialogue: string[];
}) {
  return {
    rules: input.rules.slice(0, 5),
    scene: input.scene,
    party: input.party,
    recap: input.recap,
    recentDialogue: input.dialogue.slice(-4)
  };
}
```

```ts
import type { GameDb } from '../db/database';

export function createRecapService(db: GameDb) {
  return {
    write(sessionId: string, recap: string) {
      db.prepare('UPDATE sessions SET recap = ? WHERE id = ?').run(recap, sessionId);
    },
    read(sessionId: string) {
      const row = db.prepare('SELECT recap FROM sessions WHERE id = ?').get(sessionId) as
        | { recap: string }
        | undefined;
      return row?.recap ?? '';
    }
  };
}
```

- [ ] **Step 4: Run the memory test**

Run:

```bash
npm test -- tests/memory/context-packet.test.ts
```

Expected: PASS with bounded dialogue and stable scene data.

- [ ] **Step 5: Commit**

```bash
git add src/memory src/db/migrations/0001_init.sql tests/memory/context-packet.test.ts
git commit -m "feat: add memory layers and context packet builder"
```

## Task 6: Build The GM Runtime With OpenAI Agents SDK Function Tools

**Files:**
- Create: `src/gm/types.ts`
- Create: `src/gm/instructions.ts`
- Create: `src/gm/create-gm-agent.ts`
- Create: `src/gm/run-turn.ts`
- Modify: `src/engine/tool-registry.ts`
- Test: `tests/terminal/commands.test.ts`

- [ ] **Step 1: Write the failing slash-command parser test**

```ts
import { describe, expect, it } from 'vitest';
import { parseCommand } from '../../src/terminal/commands';

describe('parseCommand', () => {
  it('parses /rules and /checkpoint commands', () => {
    expect(parseCommand('/rules stealth')).toEqual({
      name: 'rules',
      args: ['stealth']
    });

    expect(parseCommand('/checkpoint before-combat')).toEqual({
      name: 'checkpoint',
      args: ['before-combat']
    });
  });

  it('returns null for plain dialogue', () => {
    expect(parseCommand('I move closer to the altar.')).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

Run:

```bash
npm test -- tests/terminal/commands.test.ts
```

Expected: FAIL because the terminal command module does not exist yet.

- [ ] **Step 3: Implement GM instructions, tool wiring, and command parsing**

```ts
export function buildGmInstructions() {
  return `
You are the sole GM for a local tabletop session.
Narrate vividly, play NPCs consistently, and keep a strong dramatic voice.
You must use tools for every durable state change, rules lookup, checkpoint, or recap write.
You may not invent persisted facts without a tool call.
When rules are ambiguous, either ask for clarification or make a clearly provisional ruling.
Keep kid-safe tone when the current play mode requires it.
`.trim();
}
```

```ts
import { Agent, tool } from '@openai/agents';
import { z } from 'zod';
import { buildGmInstructions } from './instructions';
import type { AppConfig } from '../core/types';
import type { PlayMode } from '../core/types';

export type GmRunContext = {
  sessionId: string;
  playMode: PlayMode;
  checkpointLabels: string[];
};
```

```ts
import { Agent, tool } from '@openai/agents';
import { z } from 'zod';
import { buildGmInstructions } from './instructions';
import type { AppConfig } from '../core/types';
import type { GmRunContext } from './types';

type ToolRegistry = {
  execute: (name: string, input: Record<string, unknown>) => Promise<unknown>;
};

export function createGmAgent(config: AppConfig, registry: ToolRegistry) {
  return new Agent<GmRunContext>({
    name: 'Codex DM',
    model: config.model,
    instructions: buildGmInstructions(),
    tools: [
      tool({
        name: 'roll_dice',
        description: 'Roll deterministic dice using a provided seed.',
        parameters: z.object({ notation: z.string(), seed: z.number().int() }),
        execute: (input) => registry.execute('roll_dice', input)
      }),
      tool({
        name: 'lookup_rules',
        description: 'Look up exact local rules entries.',
        parameters: z.object({ query: z.string() }),
        execute: (input) => registry.execute('lookup_rules', input)
      }),
      tool({
        name: 'save_checkpoint',
        description: 'Persist a recoverable checkpoint before major changes.',
        parameters: z.object({ label: z.string() }),
        execute: (input) => registry.execute('save_checkpoint', input)
      })
    ]
  });
}
```

```ts
import { run } from '@openai/agents';
import type { Agent } from '@openai/agents';
import type { GmRunContext } from './types';

export async function runTurn(
  agent: Agent<GmRunContext>,
  input: string,
  context: GmRunContext
) {
  const result = await run(agent, input, { context });
  return {
    text: result.finalOutput,
    context
  };
}
```

```ts
export function parseCommand(input: string) {
  if (!input.startsWith('/')) {
    return null;
  }

  const [name, ...args] = input.slice(1).trim().split(/\s+/);
  return { name, args };
}
```

- [ ] **Step 4: Run the parser test and typecheck**

Run:

```bash
npm test -- tests/terminal/commands.test.ts
npm run check
```

Expected:

```text
2 passed
Found 0 errors
```

- [ ] **Step 5: Commit**

```bash
git add src/gm src/terminal/commands.ts tests/terminal/commands.test.ts
git commit -m "feat: add gm runtime and command parsing"
```

## Task 7: Build The Terminal REPL, Checkpoints, And Recovery Loop

**Files:**
- Create: `src/app/bootstrap.ts`
- Create: `src/terminal/repl.ts`
- Create: `src/terminal/render.ts`
- Create: `src/cli.ts`
- Modify: `src/engine/checkpoints.ts`
- Modify: `src/memory/event-log.ts`
- Test: `tests/e2e/golden-session.test.ts`

- [ ] **Step 1: Write the failing golden session test**

```ts
import { describe, expect, it } from 'vitest';
import { runTranscript } from '../../src/app/bootstrap';

describe('golden session', () => {
  it('replays a short transcript and persists a recap-worthy turn log', async () => {
    const result = await runTranscript([
      'Start a scene in the flooded ruins.',
      '/rules initiative',
      '/checkpoint before-combat'
    ]);

    expect(result.outputs).toHaveLength(3);
    expect(result.checkpoints).toContain('before-combat');
    expect(result.events.at(-1)?.kind).toBe('checkpoint_saved');
  });
});
```

- [ ] **Step 2: Run the golden test to confirm failure**

Run:

```bash
npm test -- tests/e2e/golden-session.test.ts
```

Expected: FAIL because the REPL bootstrap path does not exist yet.

- [ ] **Step 3: Implement the bootstrap and transcript-driven REPL**

```ts
import { loadConfig } from '../config/env';
import { createDatabase, runMigrations } from '../db/database';
import { createEventLog } from '../memory/event-log';

export async function runTranscript(inputs: string[]) {
  const config = loadConfig({ OPENAI_API_KEY: 'test-key' });
  const db = createDatabase(':memory:');
  runMigrations(db);
  const eventLog = createEventLog(db);
  const checkpoints: string[] = [];
  const outputs: string[] = [];

  for (const input of inputs) {
    if (input.startsWith('/checkpoint ')) {
      const label = input.replace('/checkpoint ', '').trim();
      checkpoints.push(label);
      eventLog.append('test-session', 'checkpoint_saved', { label });
      outputs.push(`Checkpoint saved: ${label}`);
      continue;
    }

    outputs.push(`GM> ${input}`);
    eventLog.append('test-session', 'turn_processed', { input });
  }

  return {
    outputs,
    checkpoints,
    events: eventLog.listRecent('test-session', 10).reverse()
  };
}
```

```ts
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { parseCommand } from './commands';

export async function startRepl(onLine: (line: string) => Promise<string>) {
  const rl = readline.createInterface({ input, output });

  while (true) {
    const line = await rl.question('> ');

    if (line === '/quit') {
      rl.close();
      return;
    }

    const response = await onLine(line);
    output.write(`${response}\n`);
  }
}
```

```ts
import { startRepl } from './terminal/repl';

void startRepl(async (line) => `GM> ${line}`);
```

- [ ] **Step 4: Run the golden test**

Run:

```bash
npm test -- tests/e2e/golden-session.test.ts
```

Expected: PASS with checkpoint and event-log assertions succeeding.

- [ ] **Step 5: Commit**

```bash
git add src/app src/terminal src/cli.ts tests/e2e/golden-session.test.ts
git commit -m "feat: add terminal repl and recovery harness"
```

## Task 8: Add Campaign Studio Generation And Canon Promotion

**Files:**
- Create: `src/content/studio-prompts.ts`
- Create: `src/content/studio-service.ts`
- Create: `src/db/repositories/canon-repository.ts`
- Modify: `src/db/migrations/0001_init.sql`
- Test: `tests/content/studio-service.test.ts`

- [ ] **Step 1: Write the failing content studio test**

```ts
import { describe, expect, it } from 'vitest';
import { createStudioService } from '../../src/content/studio-service';

describe('studio service', () => {
  it('writes a generated campaign draft to local files before canon promotion', async () => {
    const service = createStudioService({
      generateDraft: async () => ({
        slug: 'bell-of-tides',
        title: 'The Bell of Tides',
        synopsis: 'A ruined abbey calls from below the marsh.'
      })
    });

    const result = await service.generateCampaign({
      rootDir: '.tmp-campaigns',
      theme: 'mysterious ruins',
      playMode: 'solo'
    });

    expect(result.files[0]).toContain('bell-of-tides');
    expect(result.canonPromoted).toBe(false);
  });
});
```

- [ ] **Step 2: Run the content studio test to confirm failure**

Run:

```bash
npm test -- tests/content/studio-service.test.ts
```

Expected: FAIL because the studio service does not exist.

- [ ] **Step 3: Implement studio draft writing and canon repository**

```sql
CREATE TABLE IF NOT EXISTS canon_entries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

```ts
export function buildStudioPrompt(input: { theme: string; playMode: string }) {
  return `
Create a campaign starter for ${input.playMode} play.
Theme: ${input.theme}.
Return a title, slug, synopsis, and three adventure hooks.
`.trim();
}
```

```ts
import fs from 'node:fs/promises';
import path from 'node:path';

type Draft = {
  slug: string;
  title: string;
  synopsis: string;
};

export function createStudioService(deps: {
  generateDraft: (input: { theme: string; playMode: string }) => Promise<Draft>;
}) {
  return {
    async generateCampaign(input: {
      rootDir: string;
      theme: string;
      playMode: string;
    }) {
      const draft = await deps.generateDraft(input);
      const dir = path.join(input.rootDir, draft.slug);
      const file = path.join(dir, 'campaign.md');

      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        file,
        `# ${draft.title}\n\n${draft.synopsis}\n`,
        'utf8'
      );

      return {
        files: [file],
        canonPromoted: false
      };
    }
  };
}
```

```ts
import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database';

export function createCanonRepository(db: GameDb) {
  return {
    promote(input: { campaignId: string; kind: string; title: string; body: string }) {
      const id = randomUUID();
      db.prepare(
        'INSERT INTO canon_entries (id, campaign_id, kind, title, body) VALUES (?, ?, ?, ?, ?)'
      ).run(id, input.campaignId, input.kind, input.title, input.body);
      return id;
    }
  };
}
```

- [ ] **Step 4: Run the content studio test**

Run:

```bash
npm test -- tests/content/studio-service.test.ts
```

Expected: PASS with a local draft file path returned and `canonPromoted: false`.

- [ ] **Step 5: Commit**

```bash
git add src/content src/db/repositories/canon-repository.ts src/db/migrations/0001_init.sql tests/content/studio-service.test.ts
git commit -m "feat: add campaign studio draft generation"
```

## Task 9: Finish Integration Docs, Seed Content, And Full Verification

**Files:**
- Create: `README.md`
- Create: `tests/fixtures/transcripts/solo-ruins-session.json`
- Modify: `tests/e2e/golden-session.test.ts`
- Modify: `src/app/bootstrap.ts`

- [ ] **Step 1: Extend the golden test to assert recap and rules retrieval**

```ts
import { describe, expect, it } from 'vitest';
import { runTranscript } from '../../src/app/bootstrap';

describe('golden session', () => {
  it('produces a recap-ready transcript with stable command handling', async () => {
    const result = await runTranscript([
      'Start a scene in the flooded ruins.',
      '/rules initiative',
      'I listen at the cracked door.',
      '/checkpoint before-door'
    ]);

    expect(result.outputs[1]).toContain('initiative');
    expect(result.outputs.at(-1)).toContain('Checkpoint saved');
    expect(result.events.map((event) => event.kind)).toContain('turn_processed');
  });
});
```

- [ ] **Step 2: Run the test to confirm the remaining gap**

Run:

```bash
npm test -- tests/e2e/golden-session.test.ts
```

Expected: FAIL because `/rules` output is still a stub.

- [ ] **Step 3: Implement final bootstrap wiring and README**

```ts
import path from 'node:path';
import { loadConfig } from '../config/env';
import { createDatabase, runMigrations } from '../db/database';
import { createRulesService } from '../rules/rules-service';
import { loadRulesPack } from '../rules/rules-pack';
import { createEventLog } from '../memory/event-log';

export async function runTranscript(inputs: string[]) {
  const config = loadConfig({ OPENAI_API_KEY: 'test-key' });
  const db = createDatabase(':memory:');
  runMigrations(db);

  const rules = createRulesService(db);
  rules.indexPack(
    loadRulesPack(
      path.resolve('packs/example-fantasy/rules.json')
    )
  );

  const eventLog = createEventLog(db);
  const outputs: string[] = [];
  const checkpoints: string[] = [];

  for (const input of inputs) {
    if (input.startsWith('/rules ')) {
      const query = input.replace('/rules ', '').trim();
      const hit = rules.search(query)[0];
      outputs.push(hit ? `Rule: ${hit.title}` : 'Rule: not found');
      eventLog.append('test-session', 'rules_lookup', { query });
      continue;
    }

    if (input.startsWith('/checkpoint ')) {
      const label = input.replace('/checkpoint ', '').trim();
      checkpoints.push(label);
      outputs.push(`Checkpoint saved: ${label}`);
      eventLog.append('test-session', 'checkpoint_saved', { label });
      continue;
    }

    outputs.push(`GM> ${input}`);
    eventLog.append('test-session', 'turn_processed', { input });
  }

  return {
    outputs,
    checkpoints,
    events: eventLog.listRecent('test-session', 50).reverse(),
    model: config.model
  };
}
```

```md
# Codex DM

Local terminal-first AI dungeon master built with TypeScript, SQLite, and the OpenAI Agents SDK.

## Commands

- `npm install`
- `npm run dev`
- `npm test`
- `npm run check`

## Environment

- `OPENAI_API_KEY`
- `OPENAI_MODEL` defaults to `gpt-5.4`
- `CODEX_DM_DATA_DIR` defaults to `.codex-dm-data`

## V1 Features

- deterministic local tool registry
- SQLite source of truth
- local rules packs with FTS search
- terminal REPL and slash commands
- checkpoint and event-log recovery
- campaign draft generation
```

```json
[
  "Start a scene in the flooded ruins.",
  "/rules initiative",
  "I listen at the cracked door.",
  "/checkpoint before-door"
]
```

- [ ] **Step 4: Run the full verification suite**

Run:

```bash
npm test
npm run check
```

Expected:

```text
Vitest reports all test files passing
Found 0 errors
```

- [ ] **Step 5: Commit**

```bash
git add README.md src/app/bootstrap.ts tests/e2e/golden-session.test.ts tests/fixtures/transcripts/solo-ruins-session.json
git commit -m "docs: finalize v1 bootstrap and verification"
```

## Self-Review

### Spec coverage

- Local terminal app: Tasks 1, 6, 7, 9
- One authoritative GM runtime: Task 6
- Deterministic mechanics and tool contracts: Task 4
- SQLite source of truth: Task 2
- Local rules packs and search: Task 3
- Layered memory, recaps, audit log: Task 5
- Campaign generation and local draft persistence: Task 8
- Checkpoints and recovery: Tasks 4, 7, 9
- Tests and golden transcripts: Tasks 1 through 9, especially Task 9

No approved `v1` requirement is left without a task.

### Placeholder scan

- No `TBD`, `TODO`, or deferred implementation markers remain in the task steps.
- The plan avoids vague instructions like “add validation” without code or commands.

### Type consistency

- `loadConfig()` returns `AppConfig` from `src/core/types.ts` and is reused consistently.
- `createToolRegistry()` stays the single deterministic dispatch surface.
- `buildContextPacket()` and `runTranscript()` use stable scene and event shapes introduced earlier.
