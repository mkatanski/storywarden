# Table Policy And Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the phased Epic 6 + Epic 8 design: richer fixed campaign policy, policy version lifecycle with next-turn activation, durable turn identity, and owner-facing `/audit` plus `/explain-turn` surfaces without taking over Epic 2 / Epic 3 payload design.

**Architecture:** Keep policy files canonical on disk and SQLite canonical for activation and durable linkage. Phase A expands the policy schema and runtime summary flow. Phase B adds policy version metadata, turn records, and minimal `/policy` commands. Phase C adds explanation storage plus owner-facing audit/explain views keyed to `turnId` and `policyVersionId`.

**Tech Stack:** TypeScript, Node.js 22, SQLite, `better-sqlite3`, `yaml`, `zod`, `vitest`

---

## Scope Check

This plan implements the approved combined spec in three staged slices:

- `Phase A`: policy schema, loader strictness, runtime resolution, GM/context summary
- `Phase B`: policy version metadata, next-turn activation, `/policy` commands, turn identity
- `Phase C`: explanation envelopes, `/audit`, `/explain-turn`, and durable turn-to-policy linkage

This plan intentionally does not define detailed resolution event payloads for checks, passive use, advantage, or fail-forward consequences. It only prepares the shared envelope hooks those later epics must emit.

## File Map

### Phase A

- Modify: `src/policy/types.ts`
- Modify: `src/policy/policy-loader.ts`
- Create: `src/policy/default-policy.ts`
- Create: `src/policy/policy-summary.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/types.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `tests/policy/policy-loader.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/fixtures/campaign-alpha/policy/policy.v2.yaml`
- Modify: `tests/fixtures/campaign-invalid/policy/policy.v2.yaml`
- Modify: `tests/fixtures/campaign-version-mismatch/policy/policy.v2.yaml`

### Phase B

- Create: `src/db/migrations/0006_policy_lifecycle_and_turns.sql`
- Modify: `src/db/repositories/campaign-repository.ts`
- Create: `src/db/repositories/policy-version-repository.ts`
- Create: `src/db/repositories/turn-repository.ts`
- Modify: `src/memory/event-log.ts`
- Modify: `src/audit/types.ts`
- Create: `src/policy/policy-diff.ts`
- Create: `src/policy/policy-service.ts`
- Modify: `src/app/bootstrap.ts`
- Create: `tests/policy/policy-service.test.ts`
- Modify: `tests/db/game-db.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/terminal/commands.test.ts`

### Phase C

- Create: `src/db/migrations/0007_turn_explanations.sql`
- Create: `src/db/repositories/explanation-repository.ts`
- Create: `src/audit/explain-turn.ts`
- Modify: `src/audit/types.ts`
- Modify: `src/audit/turn-audit.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `tests/audit/turn-audit.test.ts`
- Modify: `tests/app/live-session.test.ts`

### Docs And Verification

- Modify: `README.md`
- Modify: `docs/current-state.md`

## Task 1: Expand The Policy Schema And Loader

**Files:**
- Modify: `tests/fixtures/campaign-alpha/policy/policy.v2.yaml`
- Modify: `tests/fixtures/campaign-invalid/policy/policy.v2.yaml`
- Modify: `tests/fixtures/campaign-version-mismatch/policy/policy.v2.yaml`
- Modify: `tests/policy/policy-loader.test.ts`
- Modify: `src/policy/types.ts`
- Modify: `src/policy/policy-loader.ts`

- [ ] **Step 1: Write the failing Phase A loader tests and fixture policies**

Replace `tests/fixtures/campaign-alpha/policy/policy.v2.yaml` with:

```yaml
schemaVersion: 1
version: 2
engine:
  locale: pl
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: soft
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: rich
  npcWarmth: warm
  kidSafetyLevel: cautious
```

Replace `tests/fixtures/campaign-invalid/policy/policy.v2.yaml` with:

```yaml
schemaVersion: 1
version: 2
engine:
  locale: pl
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: soft
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: rich
  npcWarmth: warm
  kidSafetyLevel: cautious
unexpected: true
```

Replace `tests/fixtures/campaign-version-mismatch/policy/policy.v2.yaml` with:

```yaml
schemaVersion: 1
version: 3
engine:
  locale: pl
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: soft
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: rich
  npcWarmth: warm
  kidSafetyLevel: cautious
```

Update `tests/policy/policy-loader.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { loadCampaignPolicy } from '../../src/policy/policy-loader.js';

describe('loadCampaignPolicy', () => {
  it('loads the richer versioned campaign policy shape', () => {
    const policy = loadCampaignPolicy({
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      version: 2
    });

    expect(policy.schemaVersion).toBe(1);
    expect(policy.version).toBe(2);
    expect(policy.engine).toEqual({
      locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    });
    expect(policy.judgment).toEqual({
      rollDisposition: 'standard',
      failForward: 'soft',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard'
    });
    expect(policy.tone).toEqual({
      narrationDensity: 'rich',
      npcWarmth: 'warm',
      kidSafetyLevel: 'cautious'
    });
  });

  it('rejects unknown top-level fields in the policy file', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../fixtures/campaign-invalid/', import.meta.url),
        version: 2
      })
    ).toThrowError(/unrecognized_keys|unexpected|Zod/i);
  });

  it('rejects a policy file when the YAML version does not match the requested version', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../fixtures/campaign-version-mismatch/', import.meta.url),
        version: 2
      })
    ).toThrowError(/Policy version mismatch/i);
  });
});
```

- [ ] **Step 2: Run the targeted loader test to verify failure**

Run:

```bash
npm test -- tests/policy/policy-loader.test.ts
```

Expected: FAIL because `schemaVersion`, `judgment`, and `tone` are not accepted by the current policy schema.

- [ ] **Step 3: Implement the richer fixed policy schema and keep the loader strict**

Replace `src/policy/types.ts` with:

```ts
import { z } from 'zod';

export const policySchemaVersionSchema = z.literal(1);
export const failForwardSchema = z.enum(['off', 'soft', 'strong']);
export const rollDispositionSchema = z.enum(['conservative', 'standard', 'liberal']);
export const informationGenerositySchema = z.enum(['low', 'medium', 'high']);
export const retreatSafetyValveSchema = z.enum(['off', 'soft', 'strong']);
export const rewardCadenceSchema = z.enum(['sparse', 'standard', 'generous']);
export const narrationDensitySchema = z.enum(['terse', 'balanced', 'rich']);
export const npcWarmthSchema = z.enum(['cold', 'neutral', 'warm']);
export const kidSafetyLevelSchema = z.enum(['standard', 'cautious', 'strict']);

export const campaignPolicySchema = z
  .object({
    schemaVersion: policySchemaVersionSchema,
    version: z.number().int().min(1),
    engine: z
      .object({
        locale: z.string().min(2),
        showDcs: z.boolean(),
        allowHiddenRolls: z.boolean()
      })
      .strict(),
    judgment: z
      .object({
        rollDisposition: rollDispositionSchema,
        failForward: failForwardSchema,
        informationGenerosity: informationGenerositySchema,
        retreatSafetyValve: retreatSafetyValveSchema,
        rewardCadence: rewardCadenceSchema
      })
      .strict(),
    tone: z
      .object({
        narrationDensity: narrationDensitySchema,
        npcWarmth: npcWarmthSchema,
        kidSafetyLevel: kidSafetyLevelSchema
      })
      .strict()
  })
  .strict();

export type CampaignPolicy = z.infer<typeof campaignPolicySchema>;
export type FailForwardMode = z.infer<typeof failForwardSchema>;
export type RollDisposition = z.infer<typeof rollDispositionSchema>;
export type InformationGenerosity = z.infer<typeof informationGenerositySchema>;
export type RetreatSafetyValve = z.infer<typeof retreatSafetyValveSchema>;
export type RewardCadence = z.infer<typeof rewardCadenceSchema>;
export type NarrationDensity = z.infer<typeof narrationDensitySchema>;
export type NpcWarmth = z.infer<typeof npcWarmthSchema>;
export type KidSafetyLevel = z.infer<typeof kidSafetyLevelSchema>;
```

Keep `src/policy/policy-loader.ts` strict and version-checked:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { campaignPolicySchema } from './types.js';

export function loadCampaignPolicy(input: { campaignDir: URL; version: number }) {
  const campaignDir = fileURLToPath(input.campaignDir);
  const filePath = path.join(campaignDir, 'policy', `policy.v${input.version}.yaml`);
  const policy = campaignPolicySchema.parse(YAML.parse(fs.readFileSync(filePath, 'utf8')));

  if (policy.version !== input.version) {
    throw new Error(
      `Policy version mismatch for ${filePath}: expected ${input.version}, got ${policy.version}`
    );
  }

  return policy;
}
```

- [ ] **Step 4: Run the loader test again to verify it passes**

Run:

```bash
npm test -- tests/policy/policy-loader.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the schema and loader slice**

Run:

```bash
git add src/policy/types.ts src/policy/policy-loader.ts tests/policy/policy-loader.test.ts tests/fixtures/campaign-alpha/policy/policy.v2.yaml tests/fixtures/campaign-invalid/policy/policy.v2.yaml tests/fixtures/campaign-version-mismatch/policy/policy.v2.yaml
git commit -m "feat: expand campaign policy schema"
```

## Task 2: Wire The Richer Policy Into Runtime Context

**Files:**
- Create: `src/policy/default-policy.ts`
- Create: `src/policy/policy-summary.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/types.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write failing runtime-context tests for the richer policy summary**

Update `tests/memory/context-packet.test.ts`:

```ts
      policySummary: {
        version: 2,
        engine: {
          locale: 'pl',
          showDcs: false,
          allowHiddenRolls: true
        },
        judgment: {
          rollDisposition: 'standard',
          failForward: 'soft',
          informationGenerosity: 'medium',
          retreatSafetyValve: 'soft',
          rewardCadence: 'standard'
        },
        tone: {
          narrationDensity: 'rich',
          npcWarmth: 'warm',
          kidSafetyLevel: 'cautious'
        }
      }
```

And assert:

```ts
    expect(packet.policy.version).toBe(2);
    expect(packet.policy.engine.locale).toBe('pl');
    expect(packet.policy.judgment.failForward).toBe('soft');
    expect(packet.policy.tone.npcWarmth).toBe('warm');
```

Update `tests/gm/codex-gm.test.ts` `baseContext.policySummary` and `baseContext.contextPacket.policy` to the same richer shape, then assert:

```ts
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"rollDisposition": "standard"')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"version": 2')
    );
```

Update the policy fixture inside `tests/app/live-session.test.ts`:

```yaml
schemaVersion: 1
version: 2
engine:
  locale: pl
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: soft
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: rich
  npcWarmth: warm
  kidSafetyLevel: cautious
```

And update the expectation:

```ts
          expect(context.locale).toBe('pl');
          expect(context.policySummary).toEqual({
            version: 2,
            engine: {
              locale: 'pl',
              showDcs: false,
              allowHiddenRolls: true
            },
            judgment: {
              rollDisposition: 'standard',
              failForward: 'soft',
              informationGenerosity: 'medium',
              retreatSafetyValve: 'soft',
              rewardCadence: 'standard'
            },
            tone: {
              narrationDensity: 'rich',
              npcWarmth: 'warm',
              kidSafetyLevel: 'cautious'
            }
          });
          expect(context.contextPacket.policy.engine.locale).toBe('pl');
          expect(context.contextPacket.policy.judgment.failForward).toBe('soft');
```

- [ ] **Step 2: Run the targeted runtime tests to verify failure**

Run:

```bash
npm test -- tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts
```

Expected: FAIL because the runtime still builds the old three-field policy summary and still writes the old default policy file shape.

- [ ] **Step 3: Implement default-policy helpers and runtime summary wiring**

Create `src/policy/default-policy.ts`:

```ts
import YAML from 'yaml';
import type { CampaignPolicy } from './types.js';

export function createDefaultCampaignPolicy(input: {
  version: number;
  locale: string;
}): CampaignPolicy {
  return {
    schemaVersion: 1,
    version: input.version,
    engine: {
      locale: input.locale,
      showDcs: false,
      allowHiddenRolls: true
    },
    judgment: {
      rollDisposition: 'standard',
      failForward: 'off',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard'
    },
    tone: {
      narrationDensity: 'balanced',
      npcWarmth: 'neutral',
      kidSafetyLevel: 'standard'
    }
  };
}

export function serializeCampaignPolicy(policy: CampaignPolicy) {
  return YAML.stringify(policy);
}
```

Create `src/policy/policy-summary.ts`:

```ts
import type { CampaignPolicy } from './types.js';
import type { GmPolicySummary } from '../gm/types.js';

export function buildGmPolicySummary(policy: CampaignPolicy): GmPolicySummary {
  return {
    version: policy.version,
    engine: {
      locale: policy.engine.locale,
      showDcs: policy.engine.showDcs,
      allowHiddenRolls: policy.engine.allowHiddenRolls
    },
    judgment: {
      rollDisposition: policy.judgment.rollDisposition,
      failForward: policy.judgment.failForward,
      informationGenerosity: policy.judgment.informationGenerosity,
      retreatSafetyValve: policy.judgment.retreatSafetyValve,
      rewardCadence: policy.judgment.rewardCadence
    },
    tone: {
      narrationDensity: policy.tone.narrationDensity,
      npcWarmth: policy.tone.npcWarmth,
      kidSafetyLevel: policy.tone.kidSafetyLevel
    }
  };
}
```

Update `src/gm/types.ts`:

```ts
import type {
  FailForwardMode,
  InformationGenerosity,
  KidSafetyLevel,
  NarrationDensity,
  NpcWarmth,
  RetreatSafetyValve,
  RewardCadence,
  RollDisposition
} from '../policy/types.js';

export type GmPolicySummary = {
  version: number;
  engine: {
    locale: string;
    showDcs: boolean;
    allowHiddenRolls: boolean;
  };
  judgment: {
    rollDisposition: RollDisposition;
    failForward: FailForwardMode;
    informationGenerosity: InformationGenerosity;
    retreatSafetyValve: RetreatSafetyValve;
    rewardCadence: RewardCadence;
  };
  tone: {
    narrationDensity: NarrationDensity;
    npcWarmth: NpcWarmth;
    kidSafetyLevel: KidSafetyLevel;
  };
};
```

Keep `src/memory/context-packet.ts` structurally the same, but let the richer `GmPolicySummary` flow through unchanged:

```ts
  return {
    rules: input.rules.slice(0, 5),
    scene: input.scene,
    party: input.party,
    recap: input.recap,
    recentDialogue: input.dialogue.slice(-4),
    locale: input.locale,
    policy: input.policySummary
  };
```

Update `src/app/bootstrap.ts`:

```ts
import { createDefaultCampaignPolicy, serializeCampaignPolicy } from '../policy/default-policy.js';
import { buildGmPolicySummary } from '../policy/policy-summary.js';
```

Replace the default file writer:

```ts
function buildDefaultPolicyFileContents(version: number, locale: string) {
  return serializeCampaignPolicy(
    createDefaultCampaignPolicy({
      version,
      locale
    })
  );
}
```

Update runtime resource loading to keep the full policy and to use the policy locale:

```ts
  const policy = loadCampaignPolicy({
    campaignDir: toDirectoryUrl(campaignDir),
    version: input.campaign.activePolicyVersion
  });
  const runtimeLocale = policy.engine.locale;
  const policySummary = buildGmPolicySummary(policy);

  return {
    policy,
    policySummary,
    promptBundle: resolvePromptBundle({
      campaignDir: toDirectoryUrl(campaignDir),
      locale: runtimeLocale,
      modulePromptsRoot: toDirectoryUrl(system.promptsRoot),
      defaultLocale: system.defaultLocale,
      fragments: DEFAULT_PROMPT_FRAGMENTS
    }),
    system
  };
```

Update the live GM context build:

```ts
      contextPacket: buildContextPacket({
        rules: buildRulesContext(rules, input, rulesPackId),
        scene: sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE,
        party: characters.listSummaries(campaignId),
        recap: session.recap,
        dialogue: listRecentDialogue(eventLog, sessionId, 8),
        locale: runtimeResources.policy.engine.locale,
        policySummary: runtimeResources.policySummary
      }),
      locale: runtimeResources.policy.engine.locale,
      policySummary: runtimeResources.policySummary,
```

- [ ] **Step 4: Run the targeted runtime tests to verify they pass**

Run:

```bash
npm test -- tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the Phase A runtime wiring**

Run:

```bash
git add src/policy/default-policy.ts src/policy/policy-summary.ts src/app/bootstrap.ts src/gm/types.ts src/memory/context-packet.ts tests/gm/codex-gm.test.ts tests/memory/context-packet.test.ts tests/app/live-session.test.ts
git commit -m "feat: apply rich campaign policy at runtime"
```

## Task 3: Add Policy Lifecycle Metadata, Turn Records, And Event Linkage

**Files:**
- Create: `src/db/migrations/0006_policy_lifecycle_and_turns.sql`
- Modify: `src/db/repositories/campaign-repository.ts`
- Create: `src/db/repositories/policy-version-repository.ts`
- Create: `src/db/repositories/turn-repository.ts`
- Modify: `src/memory/event-log.ts`
- Modify: `src/audit/types.ts`
- Modify: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository tests for policy metadata and turn-linked events**

Add this test to `tests/db/game-db.test.ts`:

```ts
import { createPolicyVersionRepository } from '../../src/db/repositories/policy-version-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
```

```ts
  it('stores policy version metadata and turn-linked event ids', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const eventLog = createEventLog(db);
    const policyVersions = createPolicyVersionRepository(db);
    const turns = createTurnRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const playerInputEventId = eventLog.append(
      sessionId,
      'player_input',
      { text: 'I push the door open.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    const gmResponseEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The swollen wood gives way.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    campaigns.setActivePolicy({
      id: campaignId,
      activePolicyVersion: 2,
      locale: 'pl'
    });

    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        campaignId,
        version: 1,
        status: 'active'
      })
    ]);

    expect(turns.get(turn.id)).toEqual(
      expect.objectContaining({
        id: turn.id,
        sessionId,
        sequence: 1,
        policyVersionId: 1,
        status: 'completed',
        playerInputEventId,
        gmResponseEventId
      })
    );

    expect(eventLog.listRecent(sessionId, 10)).toEqual([
      expect.objectContaining({
        eventId: gmResponseEventId,
        turnId: turn.id,
        policyVersionId: 1
      }),
      expect.objectContaining({
        eventId: playerInputEventId,
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'pl'
      })
    );
  });
```

- [ ] **Step 2: Run the targeted repository test to verify failure**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: FAIL because the new repositories, migration, campaign setter, and event-log metadata do not exist yet.

- [ ] **Step 3: Add the migration, repositories, and event metadata support**

Create `src/db/migrations/0006_policy_lifecycle_and_turns.sql`:

```sql
CREATE TABLE IF NOT EXISTS campaign_policy_versions (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft', 'active', 'superseded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at TEXT,
  PRIMARY KEY (campaign_id, version)
);

CREATE INDEX IF NOT EXISTS idx_campaign_policy_versions_campaign
ON campaign_policy_versions (campaign_id, version DESC);

CREATE TABLE IF NOT EXISTS turns (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  policy_version_id INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('in_progress', 'completed', 'failed')),
  player_input_event_id INTEGER,
  gm_response_event_id INTEGER,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  UNIQUE (session_id, sequence)
);

CREATE INDEX IF NOT EXISTS idx_turns_session_sequence
ON turns (session_id, sequence DESC);

ALTER TABLE event_log ADD COLUMN turn_id TEXT;
ALTER TABLE event_log ADD COLUMN policy_version_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_event_log_session_turn
ON event_log (session_id, turn_id);
```

Update `src/db/repositories/campaign-repository.ts` with a setter:

```ts
    setActivePolicy(input: { id: string; activePolicyVersion: number; locale: string }) {
      db.prepare(
        `UPDATE campaigns
         SET active_policy_version = ?,
             locale = ?
         WHERE id = ?`
      ).run(input.activePolicyVersion, input.locale, input.id);
    },
```

Create `src/db/repositories/policy-version-repository.ts`:

```ts
import type { GameDb } from '../database.js';

export type PolicyVersionStatus = 'draft' | 'active' | 'superseded';

export function createPolicyVersionRepository(db: GameDb) {
  return {
    upsert(input: {
      campaignId: string;
      version: number;
      status: PolicyVersionStatus;
      activatedAt?: string;
    }) {
      db.prepare(
        `INSERT INTO campaign_policy_versions (
           campaign_id,
           version,
           status,
           activated_at
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(campaign_id, version) DO UPDATE SET
           status = excluded.status,
           activated_at = COALESCE(campaign_policy_versions.activated_at, excluded.activated_at)`
      ).run(input.campaignId, input.version, input.status, input.activatedAt ?? null);
    },
    activate(input: { campaignId: string; version: number; activatedAt: string }) {
      db.prepare(
        `UPDATE campaign_policy_versions
         SET status = 'superseded'
         WHERE campaign_id = ?
           AND status = 'active'`
      ).run(input.campaignId);

      db.prepare(
        `UPDATE campaign_policy_versions
         SET status = 'active',
             activated_at = ?
         WHERE campaign_id = ?
           AND version = ?`
      ).run(input.activatedAt, input.campaignId, input.version);
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT
             campaign_id AS campaignId,
             version,
             status,
             created_at AS createdAt,
             activated_at AS activatedAt
           FROM campaign_policy_versions
           WHERE campaign_id = ?
           ORDER BY version ASC`
        )
        .all(campaignId);
    }
  };
}
```

Create `src/db/repositories/turn-repository.ts`:

```ts
import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database.js';

export function createTurnRepository(db: GameDb) {
  return {
    start(input: { sessionId: string; policyVersionId: number }) {
      const row = db
        .prepare(
          `SELECT COALESCE(MAX(sequence), 0) + 1 AS nextSequence
           FROM turns
           WHERE session_id = ?`
        )
        .get(input.sessionId) as { nextSequence: number };

      const id = randomUUID();

      db.prepare(
        `INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
         VALUES (?, ?, ?, ?, 'in_progress')`
      ).run(id, input.sessionId, row.nextSequence, input.policyVersionId);

      return {
        id,
        sessionId: input.sessionId,
        sequence: row.nextSequence,
        policyVersionId: input.policyVersionId,
        status: 'in_progress' as const
      };
    },
    complete(input: {
      id: string;
      playerInputEventId: number;
      gmResponseEventId: number;
    }) {
      db.prepare(
        `UPDATE turns
         SET status = 'completed',
             player_input_event_id = ?,
             gm_response_event_id = ?,
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(input.playerInputEventId, input.gmResponseEventId, input.id);
    },
    fail(id: string) {
      db.prepare(
        `UPDATE turns
         SET status = 'failed',
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(id);
    },
    get(id: string) {
      return (
        db
          .prepare(
            `SELECT
               id,
               session_id AS sessionId,
               sequence,
               policy_version_id AS policyVersionId,
               status,
               player_input_event_id AS playerInputEventId,
               gm_response_event_id AS gmResponseEventId,
               started_at AS startedAt,
               completed_at AS completedAt
             FROM turns
             WHERE id = ?`
          )
          .get(id) ?? null
      );
    },
    getLatestForSession(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               id,
               session_id AS sessionId,
               sequence,
               policy_version_id AS policyVersionId,
               status,
               player_input_event_id AS playerInputEventId,
               gm_response_event_id AS gmResponseEventId,
               started_at AS startedAt,
               completed_at AS completedAt
             FROM turns
             WHERE session_id = ?
             ORDER BY sequence DESC
             LIMIT 1`
          )
          .get(sessionId) ?? null
      );
    }
  };
}
```

Update `src/audit/types.ts`:

```ts
import { z } from 'zod';

export const visibilitySchema = z.enum([
  'public',
  'gm_hidden',
  'owner_audit',
  'reveal_later'
]);

export type Visibility = z.infer<typeof visibilitySchema>;

export type AuditEventEntry = {
  eventId: number;
  kind: string;
  payload: unknown;
  visibility: Visibility;
  turnId: string | null;
  policyVersionId: number | null;
};
```

Update `src/memory/event-log.ts`:

```ts
import type { GameDb } from '../db/database.js';
import type { AuditEventEntry, Visibility } from '../audit/types.js';

export function createEventLog(db: GameDb) {
  return {
    append(
      sessionId: string,
      kind: string,
      payload: unknown,
      visibility: Visibility = 'public',
      metadata: { turnId?: string; policyVersionId?: number } = {}
    ) {
      const result = db
        .prepare(
          `INSERT INTO event_log (
             session_id,
             kind,
             payload_json,
             visibility,
             turn_id,
             policy_version_id
           ) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          sessionId,
          kind,
          JSON.stringify(payload),
          visibility,
          metadata.turnId ?? null,
          metadata.policyVersionId ?? null
        ) as { lastInsertRowid: number | bigint };

      return Number(result.lastInsertRowid);
    },
    listRecent(sessionId: string, limit = 20) {
      const rows = db
        .prepare(
          `SELECT
             id AS eventId,
             kind,
             payload_json AS payloadJson,
             visibility,
             turn_id AS turnId,
             policy_version_id AS policyVersionId
           FROM event_log
           WHERE session_id = ?
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(sessionId, limit) as Array<{
        eventId: number;
        kind: string;
        payloadJson: string;
        visibility: Visibility | null;
        turnId: string | null;
        policyVersionId: number | null;
      }>;

      return rows.map((row): AuditEventEntry => ({
        eventId: row.eventId,
        kind: row.kind,
        payload: JSON.parse(row.payloadJson) as unknown,
        visibility: row.visibility ?? 'public',
        turnId: row.turnId,
        policyVersionId: row.policyVersionId
      }));
    },
    listOwnerAudit(sessionId: string) {
      return this.listRecent(sessionId, Number.MAX_SAFE_INTEGER).filter(
        (entry) => entry.visibility !== 'public'
      );
    }
  };
}
```

- [ ] **Step 4: Run the repository test again to verify it passes**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the lifecycle and turn persistence foundation**

Run:

```bash
git add src/db/migrations/0006_policy_lifecycle_and_turns.sql src/db/repositories/campaign-repository.ts src/db/repositories/policy-version-repository.ts src/db/repositories/turn-repository.ts src/memory/event-log.ts src/audit/types.ts tests/db/game-db.test.ts
git commit -m "feat: add policy lifecycle and turn persistence"
```

## Task 4: Add Policy Version Service And Minimal `/policy` Commands

**Files:**
- Create: `src/policy/policy-diff.ts`
- Create: `src/policy/policy-service.ts`
- Modify: `src/app/bootstrap.ts`
- Create: `tests/policy/policy-service.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/terminal/commands.test.ts`

- [ ] **Step 1: Write the failing policy-service and live-session command tests**

Create `tests/policy/policy-service.test.ts`:

```ts
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createPolicyVersionRepository } from '../../src/db/repositories/policy-version-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createPolicyService } from '../../src/policy/policy-service.js';
import { loadCampaignPolicy } from '../../src/policy/policy-loader.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-policy-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createPolicyService', () => {
  it('writes a draft version, computes diffs, and activates it', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const policyVersions = createPolicyVersionRepository(db);
    const eventLog = createEventLog(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      locale: 'en',
      activePolicyVersion: 1
    });

    const campaignDir = path.join(dataDir, 'campaigns', campaignId);
    await fs.mkdir(path.join(campaignDir, 'policy'), { recursive: true });
    await fs.writeFile(
      path.join(campaignDir, 'policy', 'policy.v1.yaml'),
      `schemaVersion: 1
version: 1
engine:
  locale: en
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: off
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: balanced
  npcWarmth: neutral
  kidSafetyLevel: standard
`,
      'utf8'
    );

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const service = createPolicyService({
      campaignDir,
      campaignId,
      sessionId: 'session-1',
      campaigns,
      policyVersions,
      eventLog
    });

    const draft = service.setValue('judgment.failForward', 'strong');
    expect(draft.version).toBe(2);
    expect(
      loadCampaignPolicy({
        campaignDir: new URL(`${pathToFileURL(campaignDir).href}/`),
        version: 2
      }).judgment.failForward
    ).toBe('strong');

    expect(service.diffVersions(1, 2)).toEqual([
      {
        path: 'judgment.failForward',
        from: 'off',
        to: 'strong'
      }
    ]);

    service.activateVersion(2);

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'en'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ version: 1, status: 'superseded' }),
        expect.objectContaining({ version: 2, status: 'active' })
      ])
    );
  });
});
```

Add to `tests/terminal/commands.test.ts`:

```ts
    expect(parseCommand('/policy show')).toEqual({
      name: 'policy',
      args: ['show']
    });

    expect(parseCommand('/policy activate 2')).toEqual({
      name: 'policy',
      args: ['activate', '2']
    });

    expect(parseCommand('/explain-turn latest')).toEqual({
      name: 'explain-turn',
      args: ['latest']
    });
```

Add this integration test to `tests/app/live-session.test.ts`:

```ts
  it('activates a policy version for the next turn rather than the current one', async () => {
    const dataDir = await createTempDir();
    const seenVersions: number[] = [];
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context) => {
          seenVersions.push(context.policySummary.version);
          return 'ok';
        }
      }
    );

    await session.handleInput('First turn.');
    await session.handleInput('/policy set judgment.failForward strong');
    await session.handleInput('/policy activate 2');
    await session.handleInput('Second turn.');

    expect(seenVersions).toEqual([1, 2]);
  });
```

- [ ] **Step 2: Run the targeted service and session tests to verify failure**

Run:

```bash
npm test -- tests/policy/policy-service.test.ts tests/terminal/commands.test.ts tests/app/live-session.test.ts
```

Expected: FAIL because the policy service, diff helper, and `/policy` command flow do not exist yet.

- [ ] **Step 3: Implement the policy diff helper, service, and command handling**

Create `src/policy/policy-diff.ts`:

```ts
import type { CampaignPolicy } from './types.js';

type PolicyDiffEntry = {
  path: string;
  from: unknown;
  to: unknown;
};

function flatten(value: unknown, prefix = ''): Map<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return new Map([[prefix, value]]);
  }

  const entries = new Map<string, unknown>();

  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;

    for (const [childPath, childValue] of flatten(child, path)) {
      entries.set(childPath, childValue);
    }
  }

  return entries;
}

export function diffPolicies(from: CampaignPolicy, to: CampaignPolicy): PolicyDiffEntry[] {
  const left = flatten(from);
  const right = flatten(to);
  const keys = new Set([...left.keys(), ...right.keys()]);

  return Array.from(keys)
    .sort()
    .flatMap((path) => {
      const before = left.get(path);
      const after = right.get(path);

      return Object.is(before, after) ? [] : [{ path, from: before, to: after }];
    });
}
```

Create `src/policy/policy-service.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';
import type { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import type { createPolicyVersionRepository } from '../db/repositories/policy-version-repository.js';
import type { createEventLog } from '../memory/event-log.js';
import { loadCampaignPolicy } from './policy-loader.js';
import { diffPolicies } from './policy-diff.js';
import { campaignPolicySchema } from './types.js';

function parsePolicyValue(rawValue: string) {
  return YAML.parse(rawValue);
}

function applyPathValue(policy: Record<string, unknown>, pathExpression: string, value: unknown) {
  const next = structuredClone(policy);
  const segments = pathExpression.split('.');
  let current: Record<string, unknown> = next;

  for (const segment of segments.slice(0, -1)) {
    const child = current[segment];

    if (!child || typeof child !== 'object' || Array.isArray(child)) {
      throw new Error(`Invalid policy path: ${pathExpression}`);
    }

    current = child as Record<string, unknown>;
  }

  current[segments.at(-1)!] = value;
  return next;
}

export function createPolicyService(input: {
  campaignDir: string;
  campaignId: string;
  sessionId: string;
  campaigns: ReturnType<typeof createCampaignRepository>;
  policyVersions: ReturnType<typeof createPolicyVersionRepository>;
  eventLog: ReturnType<typeof createEventLog>;
}) {
  function loadVersion(version: number) {
    return loadCampaignPolicy({
      campaignDir: new URL(`${pathToFileURL(input.campaignDir).href}/`),
      version
    });
  }

  function writeVersion(policy: ReturnType<typeof loadVersion>) {
    const filePath = path.join(input.campaignDir, 'policy', `policy.v${policy.version}.yaml`);
    fs.writeFileSync(filePath, YAML.stringify(policy), 'utf8');
  }

  return {
    showActivePolicy() {
      const campaign = input.campaigns.get(input.campaignId);

      if (!campaign) {
        throw new Error(`Missing campaign: ${input.campaignId}`);
      }

      return loadVersion(campaign.activePolicyVersion);
    },
    diffVersions(fromVersion: number, toVersion: number) {
      return diffPolicies(loadVersion(fromVersion), loadVersion(toVersion));
    },
    setValue(pathExpression: string, rawValue: string) {
      const active = this.showActivePolicy();
      const nextPolicy = campaignPolicySchema.parse(
        applyPathValue(active as Record<string, unknown>, pathExpression, parsePolicyValue(rawValue))
      );
      const nextVersion = active.version + 1;
      nextPolicy.version = nextVersion;

      writeVersion(nextPolicy);
      input.policyVersions.upsert({
        campaignId: input.campaignId,
        version: nextVersion,
        status: 'draft'
      });
      input.eventLog.append(
        input.sessionId,
        'policy_change',
        {
          changeKind: 'version_created',
          version: nextVersion,
          path: pathExpression
        },
        'owner_audit'
      );

      return nextPolicy;
    },
    activateVersion(version: number) {
      const policy = loadVersion(version);
      input.campaigns.setActivePolicy({
        id: input.campaignId,
        activePolicyVersion: policy.version,
        locale: policy.engine.locale
      });
      input.policyVersions.activate({
        campaignId: input.campaignId,
        version: policy.version,
        activatedAt: new Date().toISOString()
      });
      input.eventLog.append(
        input.sessionId,
        'policy_change',
        {
          changeKind: 'version_activated',
          version: policy.version
        },
        'owner_audit'
      );
    }
  };
}
```

Update `src/app/bootstrap.ts`:

```ts
import { createPolicyVersionRepository } from '../db/repositories/policy-version-repository.js';
import { createTurnRepository } from '../db/repositories/turn-repository.js';
import { createPolicyService } from '../policy/policy-service.js';
```

Create the repositories near the other repo initializers:

```ts
  const policyVersions = createPolicyVersionRepository(db);
  const turns = createTurnRepository(db);
```

Seed the active version metadata after campaign bootstrap:

```ts
  policyVersions.upsert({
    campaignId,
    version: persistedCampaign.activePolicyVersion,
    status: 'active',
    activatedAt: new Date().toISOString()
  });
```

Create the service after `campaignDir` is known:

```ts
  const campaignDir = buildCampaignDir(dataDir, campaignId);
  const policyService = createPolicyService({
    campaignDir,
    campaignId,
    sessionId,
    campaigns,
    policyVersions,
    eventLog
  });
```

Add a helper so each input reads the latest active policy version instead of using the startup snapshot forever:

```ts
  function getCurrentCampaign() {
    const campaign = campaigns.get(campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${campaignId}`);
    }

    return campaign;
  }

  function getCurrentRuntimeResources() {
    const campaign = getCurrentCampaign();

    return {
      campaign,
      runtimeResources: loadCampaignRuntimeResources({
        campaign,
        campaignId,
        dataDir
      })
    };
  }
```

Add a `/policy` command branch before normal narration:

```ts
    if (command?.name === 'policy') {
      const [action, ...rest] = command.args;

      if (action === 'show') {
        const policy = policyService.showActivePolicy();
        return {
          output: `Policy v${policy.version} (active): ${JSON.stringify(policy, null, 2)}`
        };
      }

      if (action === 'diff') {
        const [fromRaw, toRaw] = rest;
        const diff = policyService.diffVersions(Number(fromRaw), Number(toRaw));
        return {
          output: `Policy diff ${fromRaw} -> ${toRaw}: ${JSON.stringify(diff, null, 2)}`
        };
      }

      if (action === 'set') {
        const [pathExpression, rawValue] = rest;
        const nextPolicy = policyService.setValue(pathExpression, rawValue);
        return {
          output: `Policy draft created: v${nextPolicy.version}`
        };
      }

      if (action === 'activate') {
        const version = Number(rest[0]);
        policyService.activateVersion(version);
        return {
          output: `Policy v${version} activated for the next turn.`
        };
      }

      return {
        output: 'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>'
      };
    }
```

Before building the normal GM context, refresh the runtime resources:

```ts
    const { runtimeResources } = getCurrentRuntimeResources();
```

- [ ] **Step 4: Run the targeted service and session tests again to verify they pass**

Run:

```bash
npm test -- tests/policy/policy-service.test.ts tests/terminal/commands.test.ts tests/app/live-session.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the policy lifecycle command slice**

Run:

```bash
git add src/policy/policy-diff.ts src/policy/policy-service.ts src/app/bootstrap.ts tests/policy/policy-service.test.ts tests/app/live-session.test.ts tests/terminal/commands.test.ts
git commit -m "feat: add policy lifecycle commands"
```

## Task 5: Add Explanation Storage And Structured Audit Entries

**Files:**
- Create: `src/db/migrations/0007_turn_explanations.sql`
- Create: `src/db/repositories/explanation-repository.ts`
- Modify: `src/audit/types.ts`
- Modify: `src/audit/turn-audit.ts`
- Modify: `tests/audit/turn-audit.test.ts`

- [ ] **Step 1: Write the failing explanation-repository and audit-format tests**

Update `tests/audit/turn-audit.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createExplanationRepository } from '../../src/db/repositories/explanation-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { collectOwnerAuditEntries, serializeOwnerAudit } from '../../src/audit/turn-audit.js';

describe('audit explanations', () => {
  it('returns newest-first structured owner-audit summaries', () => {
    const entries = collectOwnerAuditEntries([
      {
        explanationRef: 'exp-1',
        eventId: 10,
        turnId: 'turn-1',
        policyVersionId: 1,
        visibility: 'owner_audit',
        decisionKind: 'policy_change',
        summary: 'Activated policy v2 for the next turn.',
        outcomeEventId: null,
        createdAt: '2026-04-19T10:00:00.000Z'
      },
      {
        explanationRef: 'exp-2',
        eventId: 11,
        turnId: 'turn-2',
        policyVersionId: 2,
        visibility: 'gm_hidden',
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId: 12,
        createdAt: '2026-04-19T11:00:00.000Z'
      }
    ]);

    expect(entries.map((entry) => entry.explanationRef)).toEqual(['exp-2', 'exp-1']);
    expect(serializeOwnerAudit(entries)).toBe(`Audit: ${JSON.stringify(entries, null, 2)}`);
  });

  it('stores explanation envelopes linked to turns and events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    explanations.create({
      explanationRef: 'exp-1',
      eventId: 20,
      turnId: turn.id,
      policyVersionId: 1,
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: 21
    });

    expect(explanations.listBySession(sessionId)).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        turnId: turn.id,
        policyVersionId: 1,
        decisionKind: 'hidden_dc'
      })
    ]);
  });
});
```

- [ ] **Step 2: Run the targeted audit test to verify failure**

Run:

```bash
npm test -- tests/audit/turn-audit.test.ts
```

Expected: FAIL because the explanation repository and structured owner-audit types do not exist yet.

- [ ] **Step 3: Add the explanation table, repository, and audit serializers**

Create `src/db/migrations/0007_turn_explanations.sql`:

```sql
CREATE TABLE IF NOT EXISTS turn_explanations (
  explanation_ref TEXT PRIMARY KEY,
  event_log_id INTEGER NOT NULL,
  turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  policy_version_id INTEGER NOT NULL,
  visibility TEXT NOT NULL,
  decision_kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  outcome_event_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_turn_explanations_turn
ON turn_explanations (turn_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_turn_explanations_visibility
ON turn_explanations (visibility, created_at DESC);
```

Extend `src/audit/types.ts`:

```ts
export type OwnerAuditEntry = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId: number | null;
  createdAt: string;
};

export type TurnExplanationDossier = {
  turnId: string;
  sequence: number;
  policyVersionId: number;
  currentActivePolicyVersion: number;
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
  explanations: OwnerAuditEntry[];
};
```

Create `src/db/repositories/explanation-repository.ts`:

```ts
import type { GameDb } from '../database.js';
import type { OwnerAuditEntry, Visibility } from '../../audit/types.js';

export function createExplanationRepository(db: GameDb) {
  return {
    create(input: {
      explanationRef: string;
      eventId: number;
      turnId: string;
      policyVersionId: number;
      visibility: Visibility;
      decisionKind: string;
      summary: string;
      outcomeEventId?: number | null;
    }) {
      db.prepare(
        `INSERT INTO turn_explanations (
           explanation_ref,
           event_log_id,
           turn_id,
           policy_version_id,
           visibility,
           decision_kind,
           summary,
           outcome_event_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.explanationRef,
        input.eventId,
        input.turnId,
        input.policyVersionId,
        input.visibility,
        input.decisionKind,
        input.summary,
        input.outcomeEventId ?? null
      );
    },
    listBySession(sessionId: string): OwnerAuditEntry[] {
      return db
        .prepare(
          `SELECT
             explanation_ref AS explanationRef,
             event_log_id AS eventId,
             turn_explanations.turn_id AS turnId,
             policy_version_id AS policyVersionId,
             visibility,
             decision_kind AS decisionKind,
             summary,
             outcome_event_id AS outcomeEventId,
             turn_explanations.created_at AS createdAt
           FROM turn_explanations
           JOIN turns ON turns.id = turn_explanations.turn_id
           WHERE turns.session_id = ?
           ORDER BY turn_explanations.created_at DESC`
        )
        .all(sessionId) as OwnerAuditEntry[];
    },
    listByTurn(turnId: string): OwnerAuditEntry[] {
      return db
        .prepare(
          `SELECT
             explanation_ref AS explanationRef,
             event_log_id AS eventId,
             turn_id AS turnId,
             policy_version_id AS policyVersionId,
             visibility,
             decision_kind AS decisionKind,
             summary,
             outcome_event_id AS outcomeEventId,
             created_at AS createdAt
           FROM turn_explanations
           WHERE turn_id = ?
           ORDER BY created_at ASC`
        )
        .all(turnId) as OwnerAuditEntry[];
    }
  };
}
```

Replace `src/audit/turn-audit.ts` with:

```ts
import type { OwnerAuditEntry } from './types.js';

export function collectOwnerAuditEntries(entries: OwnerAuditEntry[]) {
  return entries
    .filter((entry) => entry.visibility !== 'public')
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function serializeOwnerAudit(entries: OwnerAuditEntry[]) {
  if (entries.length === 0) {
    return 'Audit: no hidden mechanics recorded yet.';
  }

  return `Audit: ${JSON.stringify(entries, null, 2)}`;
}
```

- [ ] **Step 4: Run the audit test again to verify it passes**

Run:

```bash
npm test -- tests/audit/turn-audit.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the explanation storage slice**

Run:

```bash
git add src/db/migrations/0007_turn_explanations.sql src/db/repositories/explanation-repository.ts src/audit/types.ts src/audit/turn-audit.ts tests/audit/turn-audit.test.ts
git commit -m "feat: add structured turn explanations"
```

## Task 6: Integrate Turn Capture, `/audit`, And `/explain-turn`

**Files:**
- Create: `src/audit/explain-turn.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing integration tests for `/audit` and `/explain-turn`**

Add this helper import near the top of `tests/app/live-session.test.ts`:

```ts
import { createExplanationRepository } from '../../src/db/repositories/explanation-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
```

Add these tests:

```ts
  it('returns structured explanation envelopes for /audit', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async () => 'ok'
      }
    );

    await session.handleInput('Open the sealed door.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-hidden-dc',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain(`"turnId": "${latestTurn.id}"`);
  });

  it('explains the latest turn against the turn policy version even after activation moves on', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async () => 'ok'
      }
    );

    await session.handleInput('Inspect the archway.');
    await session.handleInput('/policy set judgment.failForward strong');
    await session.handleInput('/policy activate 2');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-passive',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      visibility: 'owner_audit',
      decisionKind: 'passive_notice',
      summary: 'Used a passive threshold instead of asking for a roll.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    const result = await session.handleInput('/explain-turn latest');

    expect(result.output).toContain(`"policyVersionId": ${latestTurn.policyVersionId}`);
    expect(result.output).toContain('"currentActivePolicyVersion": 2');
    expect(result.output).toContain('"decisionKind": "passive_notice"');
  });
```

- [ ] **Step 2: Run the targeted integration tests to verify failure**

Run:

```bash
npm test -- tests/app/live-session.test.ts
```

Expected: FAIL because live turns are not yet recorded durably, `/audit` still reads raw event-log visibility entries, and `/explain-turn` does not exist.

- [ ] **Step 3: Add turn capture and owner-facing explain surfaces**

Create `src/audit/explain-turn.ts`:

```ts
import type { OwnerAuditEntry, TurnExplanationDossier } from './types.js';

export function buildTurnExplanationDossier(input: {
  turn: {
    id: string;
    sequence: number;
    policyVersionId: number;
    playerInputEventId: number | null;
    gmResponseEventId: number | null;
  };
  currentActivePolicyVersion: number;
  explanations: OwnerAuditEntry[];
}): TurnExplanationDossier {
  return {
    turnId: input.turn.id,
    sequence: input.turn.sequence,
    policyVersionId: input.turn.policyVersionId,
    currentActivePolicyVersion: input.currentActivePolicyVersion,
    playerInputEventId: input.turn.playerInputEventId,
    gmResponseEventId: input.turn.gmResponseEventId,
    explanations: input.explanations
  };
}

export function serializeTurnExplanation(dossier: TurnExplanationDossier | null) {
  if (!dossier) {
    return 'Explain turn: no recorded turn found.';
  }

  if (dossier.explanations.length === 0) {
    return `Explain turn: ${JSON.stringify(
      {
        ...dossier,
        message: 'No hidden or policy-relevant decisions recorded for this turn.'
      },
      null,
      2
    )}`;
  }

  return `Explain turn: ${JSON.stringify(dossier, null, 2)}`;
}
```

Update `src/app/bootstrap.ts` imports:

```ts
import { createExplanationRepository } from '../db/repositories/explanation-repository.js';
import { buildTurnExplanationDossier, serializeTurnExplanation } from '../audit/explain-turn.js';
```

Create the repository:

```ts
  const explanations = createExplanationRepository(db);
```

Replace the `/audit` branch:

```ts
    if (command?.name === 'audit') {
      return {
        output: serializeOwnerAudit(
          collectOwnerAuditEntries(explanations.listBySession(sessionId))
        )
      };
    }
```

Add `/explain-turn`:

```ts
    if (command?.name === 'explain-turn') {
      const selector = command.args[0] ?? 'latest';
      const turn =
        selector === 'latest'
          ? turns.getLatestForSession(sessionId)
          : turns.get(selector);
      const currentCampaign = campaigns.get(campaignId);

      return {
        output: serializeTurnExplanation(
          turn && currentCampaign
            ? buildTurnExplanationDossier({
                turn,
                currentActivePolicyVersion: currentCampaign.activePolicyVersion,
                explanations: explanations.listByTurn(turn.id)
              })
            : null
        )
      };
    }
```

Wrap the normal play flow in a durable turn:

```ts
    const { runtimeResources } = getCurrentRuntimeResources();
    const turn = turns.start({
      sessionId,
      policyVersionId: runtimeResources.policy.version
    });

    try {
      const playerInputEventId = eventLog.append(
        sessionId,
        'player_input',
        { text: input },
        'public',
        {
          turnId: turn.id,
          policyVersionId: turn.policyVersionId
        }
      );

      const output = await runNarration(input, context, { registry });

      const gmResponseEventId = eventLog.append(
        sessionId,
        'gm_response',
        { text: output },
        'public',
        {
          turnId: turn.id,
          policyVersionId: turn.policyVersionId
        }
      );

      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId
      });
      sessions.updateRecap(sessionId, appendRecap(session.recap, input, output));

      return { output };
    } catch (error) {
      turns.fail(turn.id);
      throw error;
    }
```

- [ ] **Step 4: Run the integration tests again to verify they pass**

Run:

```bash
npm test -- tests/app/live-session.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the owner-facing audit and explain integration**

Run:

```bash
git add src/audit/explain-turn.ts src/app/bootstrap.ts tests/app/live-session.test.ts
git commit -m "feat: add audit and explain-turn surfaces"
```

## Task 7: Update Docs And Run Full Verification

**Files:**
- Modify: `README.md`
- Modify: `docs/current-state.md`

- [ ] **Step 1: Update the user-facing docs for policy lifecycle and explainability**

Update `README.md` command list:

```md
- `/policy show` displays the active campaign policy
- `/policy diff <from> <to>` shows field-level differences between policy versions
- `/policy set <path> <value>` writes the next draft policy version
- `/policy activate <version>` activates a policy version for the next turn
- `/audit` shows structured hidden-mechanics explanations for the current session
- `/explain-turn <turn-id|latest>` explains one recorded turn with its captured policy version
```

Update the `README.md` feature list:

```md
- versioned policy files plus next-turn activation lifecycle
- durable turn identities linked to policy versions
- owner-facing `/audit` and `/explain-turn` explanations without exposing hidden rulings during play
```

Update `docs/current-state.md`:

```md
### Prompt And Policy Support

- campaign policy files: `campaigns/<campaign-id>/policy/policy.vN.yaml`
- richer fixed table-style policy schema with versioned activation
- minimal operator policy commands for show, diff, set, and activate
- prompt fragment resolution with locale fallback
- campaign prompt overrides on disk

### Audit Support

- visibility values: `public`, `gm_hidden`, `owner_audit`, `reveal_later`
- durable turn ids linked to policy versions
- `/audit` for structured hidden decision summaries
- `/explain-turn` for one-turn owner explanations
```

- [ ] **Step 2: Run the targeted regression suite for this epic**

Run:

```bash
npm test -- tests/policy/policy-loader.test.ts tests/policy/policy-service.test.ts tests/gm/codex-gm.test.ts tests/memory/context-packet.test.ts tests/audit/turn-audit.test.ts tests/db/game-db.test.ts tests/app/live-session.test.ts
```

Expected: PASS.

- [ ] **Step 3: Run the repo typecheck/lint gate**

Run:

```bash
npm run check
```

Expected: PASS.

- [ ] **Step 4: Run the full test suite**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 5: Commit the docs and verification pass**

Run:

```bash
git add README.md docs/current-state.md
git commit -m "docs: describe table policy lifecycle and turn explanations"
```
