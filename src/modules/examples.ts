import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { z, type ZodIssue } from 'zod';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createRuntimeSubjectEffectRepository } from '../db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../db/repositories/runtime-subject-resource-repository.js';
import { createCadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import { createProgressionRepository } from '../db/repositories/progression-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { createTurnRepository } from '../db/repositories/turn-repository.js';
import { createEventLog } from '../memory/event-log.js';
import { createCharacterSchemaValidator } from '../characters/schema-validator.js';
import { createCharacterStateProjectionService } from '../character-state/projection-service.js';
import { createResourceStateService } from '../character-state/resource-state-service.js';
import { createEffectStateService } from '../character-state/effect-state-service.js';
import { createRecoveryService } from '../character-state/recovery-service.js';
import { createResolutionService } from '../resolution/service.js';
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import { cadenceCommandSchema } from '../cadence/types.js';
import type { ModuleDiagnostic } from './diagnostics.js';
import { createModuleDiagnostic } from './diagnostics.js';
import type { LoadedSystemModule } from './types.js';

const exampleStringSchema = z.string().min(1);
const exampleObjectSchema = z.record(z.string(), z.unknown());
const exampleRuntimeSubjectRefSchema = z
  .object({
    kind: z.literal('character'),
    id: exampleStringSchema
  })
  .strict();
const participantRequestSchema = z
  .union([
    z
      .object({
        source: z.enum(['rolled', 'hidden_roll']),
        seed: z.number(),
        edge: z
          .object({
            advantageCount: z.number(),
            disadvantageCount: z.number()
          })
          .strict()
          .optional()
      })
      .strict(),
    z
      .object({
        source: z.literal('passive'),
        reasonCode: exampleStringSchema
      })
      .strict(),
    z
      .object({
        source: z.literal('auto'),
        reasonCode: exampleStringSchema
      })
      .strict()
  ]);

const exampleCharacterSchema = z
  .object({
    id: exampleStringSchema,
    role: z.enum(['actor', 'opponent']).default('actor'),
    moduleSheet: exampleObjectSchema,
    // Temporary current-platform seam for authoring examples. This is not a promise
    // of a universal derived-value engine; it only seeds today's runtime services.
    derivedCache: exampleObjectSchema.default({})
  })
  .strict();

const exampleBaseSchema = z
  .object({
    id: exampleStringSchema,
    ruleIds: z.array(exampleStringSchema).default([]),
    characters: z.array(exampleCharacterSchema).default([]),
    expect: exampleObjectSchema
  })
  .strict();

const resolutionRequestBaseSchema = z
  .object({
    profileId: exampleStringSchema,
    actorSubject: exampleRuntimeSubjectRefSchema,
    actor: participantRequestSchema,
    requestedClassification: z.literal('success_with_cost').optional()
  })
  .strict();

const resolutionCheckOrSaveRequestSchema = z
  .object({
    method: z.enum(['check', 'save']),
    payload: resolutionRequestBaseSchema.extend({
      target: exampleObjectSchema
    })
  })
  .strict();

const resolutionAttackRequestSchema = z
  .object({
    method: z.literal('attack'),
    payload: resolutionRequestBaseSchema.extend({
      opponentSubject: exampleRuntimeSubjectRefSchema.optional(),
      targetOverride: exampleObjectSchema.optional(),
      targetVisibility: z.enum(['public', 'hidden']).optional()
    })
  })
  .strict()
  .superRefine((example, ctx) => {
    if (example.payload.opponentSubject || example.payload.targetOverride) {
      return;
    }

    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['payload', 'opponentSubject'],
      message: 'Attack examples require opponentSubject or targetOverride'
    });
  });

const resolutionContestRequestSchema = z
  .object({
    method: z.literal('contest'),
    payload: resolutionRequestBaseSchema.extend({
      opponentSubject: exampleRuntimeSubjectRefSchema,
      opponent: participantRequestSchema
    })
  })
  .strict();

const characterExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('character'),
  request: z
    .object({
      sheet: exampleObjectSchema
    })
    .strict()
});

const resolutionExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('resolution'),
  request: z.discriminatedUnion('method', [
    resolutionCheckOrSaveRequestSchema,
    resolutionAttackRequestSchema,
    resolutionContestRequestSchema
  ])
});

const resourceSpendRequestSchema = z
  .object({
    method: z.literal('spend'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        resourceId: exampleStringSchema,
        amount: z.number(),
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const resourceRestoreRequestSchema = z
  .object({
    method: z.literal('restore'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        resourceId: exampleStringSchema,
        amount: z.number(),
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const resourceSetRequestSchema = z
  .object({
    method: z.literal('set'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        resourceId: exampleStringSchema,
        value: z.number(),
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const resourceExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('resource'),
  request: z.discriminatedUnion('method', [
    resourceSpendRequestSchema,
    resourceRestoreRequestSchema,
    resourceSetRequestSchema
  ])
});

const effectApplyRequestSchema = z
  .object({
    method: z.literal('apply'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        effectId: exampleStringSchema,
        reasonCode: exampleStringSchema,
        state: exampleObjectSchema.optional()
      })
      .strict()
  })
  .strict();

const effectRemoveRequestSchema = z
  .object({
    method: z.literal('remove'),
    payload: z
      .object({
        effectStateId: exampleStringSchema,
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const effectExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('effect'),
  request: z.discriminatedUnion('method', [
    effectApplyRequestSchema,
    effectRemoveRequestSchema
  ])
});

const recoveryExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('recovery'),
  request: z
    .object({
      method: z.literal('apply'),
      payload: z
        .object({
          characterId: exampleStringSchema,
          recoveryId: exampleStringSchema,
          context: exampleObjectSchema,
          reasonCode: exampleStringSchema
        })
        .strict()
    })
    .strict()
});

const cadenceExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('cadence'),
  request: z
    .object({
      command: cadenceCommandSchema
    })
    .strict()
});

const moduleExampleSchema = z.discriminatedUnion('kind', [
  characterExampleSchema,
  resolutionExampleSchema,
  resourceExampleSchema,
  effectExampleSchema,
  recoveryExampleSchema,
  cadenceExampleSchema
]);

export type ModuleExample = z.infer<typeof moduleExampleSchema>;

export type ModuleExampleRunResult = {
  id: string;
  kind: ModuleExample['kind'];
  ok: boolean;
  expected: ModuleExample['expect'];
  actual: Record<string, unknown>;
};

export type ModuleExampleEntry =
  | {
      fileName: string;
      ok: true;
      value: ModuleExample;
    }
  | {
      fileName: string;
      ok: false;
      kind: 'schema' | 'yaml';
      errorMessage: string;
    };

type ExampleIdentity = {
  rootDir: string;
  moduleId?: string;
  moduleVersion?: string;
};

type CloseableGameDb = ReturnType<typeof createDatabase> & {
  close: () => void;
};

type ExampleRuntime = {
  db: CloseableGameDb;
  characterSchemaValidator: ReturnType<typeof createCharacterSchemaValidator>;
  characterRepo: ReturnType<typeof createCharacterRepository>;
  resolutionService: ReturnType<typeof createResolutionService>;
  resourceService: ReturnType<typeof createResourceStateService>;
  effectService: ReturnType<typeof createEffectStateService>;
  recoveryService: ReturnType<typeof createRecoveryService>;
  cadenceService: ReturnType<typeof createCadenceService>;
};

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function formatZodIssues(issues: ZodIssue[]) {
  return issues
    .map((issue) => {
      const pathLabel = issue.path.length > 0 ? issue.path.join('.') : '/';
      return `${pathLabel} ${issue.message}`;
    })
    .join('; ');
}

function isYamlFile(fileName: string) {
  return /\.ya?ml$/i.test(fileName);
}

function readExampleDocument(filePath: string) {
  return YAML.parse(fs.readFileSync(filePath, 'utf8'));
}

function exampleCharacterIdIssues(example: ModuleExample): ZodIssue[] {
  const seen = new Set<string>();
  const issues: ZodIssue[] = [];

  example.characters.forEach((character, index) => {
    if (seen.has(character.id)) {
      issues.push({
        code: 'custom',
        path: ['characters', index, 'id'],
        message: `Duplicate example character id "${character.id}"`
      });
      return;
    }

    seen.add(character.id);
  });

  return issues;
}

function safeParseExampleFile(filePath: string) {
  try {
    const parsed = readExampleDocument(filePath);
    const result = moduleExampleSchema.safeParse(parsed);

    if (!result.success) {
      return {
        ok: false as const,
        kind: 'schema' as const,
        issues: result.error.issues
      };
    }

    const characterIdIssues = exampleCharacterIdIssues(result.data);

    if (characterIdIssues.length > 0) {
      return {
        ok: false as const,
        kind: 'schema' as const,
        issues: characterIdIssues
      };
    }

    return {
      ok: true as const,
      value: result.data
    };
  } catch (error) {
    return {
      ok: false as const,
      kind: 'yaml' as const,
      error
    };
  }
}

function addExampleDiagnostic(
  diagnostics: ModuleDiagnostic[],
  identity: ExampleIdentity,
  fileName: string,
  message: string,
  fieldPath?: string
) {
  diagnostics.push(
    createModuleDiagnostic({
      code: 'module_example_invalid',
      message,
      rootDir: identity.rootDir,
      moduleId: identity.moduleId,
      moduleVersion: identity.moduleVersion,
      file: path.posix.join('examples', fileName),
      path: fieldPath
    })
  );
}

type ExampleKnownIds = {
  ruleIds?: Set<string>;
  resourceIds?: Set<string>;
  effectIds?: Set<string>;
  recoveryIds?: Set<string>;
  profileIds?: Set<string>;
  counterIds?: Set<string>;
  travelPaceIds?: Set<string>;
  restKindIds?: Set<string>;
  actionSlotIds?: Set<string>;
};

function validateExampleReferences(input: {
  identity: ExampleIdentity;
  knownIds: ExampleKnownIds;
  example: ModuleExample;
  fileName: string;
}) {
  const diagnostics: ModuleDiagnostic[] = [];
  const knownIds = input.knownIds;
  const characterIds = new Set(input.example.characters.map((character) => character.id));

  const addReferenceIssue = (message: string, diagnosticPath?: string) => {
    addExampleDiagnostic(diagnostics, input.identity, input.fileName, message, diagnosticPath);
  };

  const assertKnownCharacterId = (
    characterId: unknown,
    message: string,
    diagnosticPath: string
  ) => {
    if (typeof characterId === 'string' && !characterIds.has(characterId)) {
      addReferenceIssue(`${message} "${characterId}"`, diagnosticPath);
    }
  };

  const assertKnownSubjectRef = (
    subject: unknown,
    message: string,
    diagnosticPath: string
  ) => {
    if (!subject || typeof subject !== 'object' || Array.isArray(subject)) {
      addReferenceIssue(`${message} must be an object`, diagnosticPath);
      return;
    }

    const typedSubject = subject as Record<string, unknown>;

    if (typedSubject.kind !== 'character') {
      addReferenceIssue(`${message} must use a character subject`, diagnosticPath);
      return;
    }

    if (typeof typedSubject.id !== 'string' || !characterIds.has(typedSubject.id)) {
      addReferenceIssue(`${message} "${String(typedSubject.id)}"`, diagnosticPath);
    }
  };

  for (const [index, ruleId] of input.example.ruleIds.entries()) {
    if (knownIds.ruleIds && !knownIds.ruleIds.has(ruleId)) {
      addReferenceIssue(`Unknown rule id "${ruleId}"`, `ruleIds[${index}]`);
    }
  }

  if (input.example.kind === 'resolution') {
    const profileId = input.example.request.payload.profileId;

    if (typeof profileId === 'string' && knownIds.profileIds && !knownIds.profileIds.has(profileId)) {
      addReferenceIssue(
        `Unknown resolution profile id "${profileId}"`,
        'request.payload.profileId'
      );
    }

    assertKnownSubjectRef(
      input.example.request.payload.actorSubject,
      'Unknown resolution actorSubject',
      'request.payload.actorSubject'
    );

    if (
      input.example.request.method === 'attack' ||
      input.example.request.method === 'contest'
    ) {
      assertKnownSubjectRef(
        input.example.request.payload.opponentSubject,
        'Unknown resolution opponentSubject',
        'request.payload.opponentSubject'
      );
    }
  }

  if (input.example.kind === 'resource') {
    const resourceId = input.example.request.payload.resourceId;

    if (typeof resourceId === 'string' && knownIds.resourceIds && !knownIds.resourceIds.has(resourceId)) {
      addReferenceIssue(`Unknown resource id "${resourceId}"`, 'request.payload.resourceId');
    }

    if (
      input.example.request.method === 'spend' ||
      input.example.request.method === 'restore' ||
      input.example.request.method === 'set'
    ) {
      assertKnownCharacterId(
        input.example.request.payload.characterId,
        'Unknown resource characterId',
        'request.payload.characterId'
      );
    }
  }

  if (input.example.kind === 'effect') {
    if (input.example.request.method === 'apply') {
      const effectId = input.example.request.payload.effectId;

      if (typeof effectId === 'string' && knownIds.effectIds && !knownIds.effectIds.has(effectId)) {
        addReferenceIssue(`Unknown effect id "${effectId}"`, 'request.payload.effectId');
      }

      assertKnownCharacterId(
        input.example.request.payload.characterId,
        'Unknown effect characterId',
        'request.payload.characterId'
      );
    }
  }

  if (input.example.kind === 'recovery') {
    const recoveryId = input.example.request.payload.recoveryId;

    if (typeof recoveryId === 'string' && knownIds.recoveryIds && !knownIds.recoveryIds.has(recoveryId)) {
      addReferenceIssue(`Unknown recovery id "${recoveryId}"`, 'request.payload.recoveryId');
    }

    assertKnownCharacterId(
      input.example.request.payload.characterId,
      'Unknown recovery characterId',
      'request.payload.characterId'
    );
  }

  if (input.example.kind === 'cadence') {
    const command = input.example.request.command;

    switch (command.kind) {
      case 'start_combat': {
        if (knownIds.counterIds && !knownIds.counterIds.has(command.counterKey)) {
          addReferenceIssue(
            `Unknown cadence counter id "${command.counterKey}"`,
            'request.command.counterKey'
          );
        }

        const combatantIds = new Set(command.combatants.map((combatant) => combatant.combatantId));

        command.combatants.forEach((combatant, index) => {
          assertKnownSubjectRef(
            combatant.subject,
            'Unknown cadence combatant subject',
            `request.command.combatants[${index}].subject`
          );
        });

        if (!combatantIds.has(command.activeCombatantId)) {
          addReferenceIssue(
            `Cadence activeCombatantId "${command.activeCombatantId}" is not declared in command.combatants`,
            'request.command.activeCombatantId'
          );
        }

        command.initiativeOrder.forEach((entry, index) => {
          if (!combatantIds.has(entry.combatantId)) {
            addReferenceIssue(
              `Cadence initiativeOrder references unknown combatant id "${entry.combatantId}"`,
              `request.command.initiativeOrder[${index}].combatantId`
            );
          }
        });
        break;
      }
      case 'add_combatant':
        assertKnownSubjectRef(
          command.subject,
          'Unknown cadence combatant subject',
          'request.command.subject'
        );
        break;
      case 'advance_round':
        if (knownIds.counterIds && !knownIds.counterIds.has(command.counterKey)) {
          addReferenceIssue(
            `Unknown cadence counter id "${command.counterKey}"`,
            'request.command.counterKey'
          );
        }
        break;
      case 'consume_action_slot':
        if (knownIds.actionSlotIds && !knownIds.actionSlotIds.has(command.slotKey)) {
          addReferenceIssue(
            `Unknown action slot id "${command.slotKey}"`,
            'request.command.slotKey'
          );
        }
        break;
      case 'set_travel_pace':
        if (knownIds.travelPaceIds && !knownIds.travelPaceIds.has(command.paceId)) {
          addReferenceIssue(
            `Unknown travel pace id "${command.paceId}"`,
            'request.command.paceId'
          );
        }
        break;
      case 'start_rest':
        if (knownIds.restKindIds && !knownIds.restKindIds.has(command.restKindId)) {
          addReferenceIssue(
            `Unknown rest kind id "${command.restKindId}"`,
            'request.command.restKindId'
          );
        }

        command.subjects.forEach((subject, index) => {
          assertKnownSubjectRef(
            subject,
            'Unknown cadence rest subject',
            `request.command.subjects[${index}]`
          );
        });
        break;
      default:
        break;
    }
  }

  return diagnostics;
}

export function loadModuleExampleEntries(examplesDir: string): ModuleExampleEntry[] {
  if (!fs.existsSync(examplesDir)) {
    return [];
  }

  return fs
    .readdirSync(examplesDir)
    .filter(isYamlFile)
    .sort((left, right) => left.localeCompare(right))
    .map((fileName) => {
      const filePath = path.join(examplesDir, fileName);
      const parsed = safeParseExampleFile(filePath);

      if (parsed.ok) {
        return {
          fileName,
          ok: true,
          value: parsed.value
        } as const;
      }

      return {
        fileName,
        ok: false,
        kind: parsed.kind,
        errorMessage:
          parsed.kind === 'schema'
            ? `Invalid example document at ${filePath}: ${formatZodIssues(parsed.issues)}`
            : `Invalid example YAML at ${filePath}: ${toMessage(parsed.error)}`
      } as const;
    });
}

export function loadModuleExamples(examplesDir: string): ModuleExample[] {
  return loadModuleExampleEntries(examplesDir).flatMap((entry) =>
    entry.ok ? [entry.value] : []
  );
}

export function validateModuleExamples(input: {
  identity: ExampleIdentity;
  knownIds?: ExampleKnownIds;
  examplesDir: string;
  characterSchemaValidator?: Pick<
    ReturnType<typeof createCharacterSchemaValidator>,
    'validate'
  >;
}): ModuleDiagnostic[] {
  if (!fs.existsSync(input.examplesDir)) {
    return [];
  }

  const diagnostics: ModuleDiagnostic[] = [];

  const validateExampleSheet = (example: ModuleExample, fileName: string) => {
    if (!input.characterSchemaValidator) {
      return;
    }

    const validateSheet = (sheet: unknown, sheetPath: string) => {
      try {
        input.characterSchemaValidator?.validate(sheet);
      } catch (error) {
        addExampleDiagnostic(
          diagnostics,
          input.identity,
          fileName,
          toMessage(error),
          sheetPath
        );
      }
    };

    example.characters.forEach((character, index) => {
      validateSheet(character.moduleSheet, `characters[${index}].moduleSheet`);
    });

    if (example.kind === 'character') {
      validateSheet(example.request.sheet, 'request.sheet');
    }
  };

  for (const entry of loadModuleExampleEntries(input.examplesDir)) {
    if (!entry.ok) {
      addExampleDiagnostic(diagnostics, input.identity, entry.fileName, entry.errorMessage);
      continue;
    }

    validateExampleSheet(entry.value, entry.fileName);

    if (input.knownIds) {
      diagnostics.push(
        ...validateExampleReferences({
          identity: input.identity,
          knownIds: input.knownIds,
          example: entry.value,
          fileName: entry.fileName
        })
      );
    }
  }

  return diagnostics;
}

function closeExampleDatabase(db: CloseableGameDb | undefined) {
  db?.close();
}

function createExampleRuntime(
  system: LoadedSystemModule,
  characters: ModuleExample['characters']
): ExampleRuntime {
  const db = createDatabase(':memory:') as CloseableGameDb;

  try {
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characterRepo = createCharacterRepository(db);
    const resourceRepo = createRuntimeSubjectResourceRepository(db);
    const effectRepo = createRuntimeSubjectEffectRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const progression = createProgressionRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const eventLog = createEventLog(db);
    const campaignId = campaigns.create({
      name: 'Module Example Campaign',
      playMode: 'solo',
      systemModuleId: system.id,
      systemModuleVersion: system.version
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Module Example Session'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });
    const characterSchemaValidator = createCharacterSchemaValidator(system.character.schemaPath);

    for (const character of characters) {
      const moduleSheet = characterSchemaValidator.validate(character.moduleSheet);

      characterRepo.upsert({
        id: character.id,
        campaignId,
        systemModuleId: system.id,
        systemModuleVersion: system.version,
        kind: character.role === 'opponent' ? 'npc' : 'player',
        sheetVersion: 1,
        moduleSheet,
        // Examples may seed derivedCache because today's runtime already depends on it.
        derivedCache: character.derivedCache
      });
    }

    const projectionService = createCharacterStateProjectionService({
      resourceRepo,
      effectRepo,
      resources: system.resources,
      effects: system.effects
    });
    const resourceService = createResourceStateService({
      resourceRepo,
      resources: system.resources.resources
    });
    const effectService = createEffectStateService({
      effectRepo,
      effectDefinitions: system.effects.effects
    });
    const recoveryService = createRecoveryService({
      recoveries: system.resources.recoveries,
      resourceDefinitions: system.resources.resources,
      effectDefinitions: system.effects.effects,
      resourceService,
      effectService,
      transaction: <T>(work: () => T) => db.transaction(work)()
    });
    const cadenceDefinitions =
      system.cadence?.definitions ?? {
        initiative: undefined,
        counters: [],
        actionSlots: [],
        travelPaces: [],
        restKinds: []
      };
    const cadenceProjector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions
    });

    for (const character of characters) {
      const record = characterRepo.get(character.id);

      if (record) {
        projectionService.reconcileCharacterState({
          character: record,
          trigger: 'startup'
        });
      }
    }

    const cadenceEffectService = {
      evaluateEffectExpiry: ({
        subject,
        context
      }: {
        subject: { kind: 'character' | 'encounter_entity'; id: string };
        context: Parameters<typeof effectService.evaluateEffectExpiry>[0]['context'];
      }) =>
        subject.kind === 'character'
          ? effectService.evaluateEffectExpiry({
              characterId: subject.id,
              context
            })
          : {
              expiringEffectIds: [],
              durationUpdates: []
            },
      expireEffects: (input: Parameters<typeof effectService.expireEffects>[0]) =>
        effectService.expireEffects(input)
    };
    const cadenceRecoveryService = {
      applyRecovery: ({
        subject,
        recoveryId,
        context,
        reasonCode
      }: {
        subject: { kind: 'character' | 'encounter_entity'; id: string };
        recoveryId: string;
        context: Parameters<typeof recoveryService.applyRecovery>[0]['context'];
        reasonCode: string;
      }) => {
        if (subject.kind !== 'character') {
          return undefined;
        }

        return recoveryService.applyRecovery({
          characterId: subject.id,
          recoveryId,
          context,
          reasonCode
        });
      }
    };
    const cadenceService = createCadenceService({
      sessionId,
      progression,
      cadenceState,
      projector: cadenceProjector,
      cadenceDefinitions,
      eventLog,
      listCharacterIds: () => characters.map((character) => character.id),
      effectService: cadenceEffectService,
      recoveryService: cadenceRecoveryService,
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      transaction: <T>(work: () => T) => db.transaction(work)()
    });
    const resolutionService = createResolutionService({
      profiles: system.resolution?.profiles ?? [],
      getSubject: (subject) => {
        if (subject.kind !== 'character') {
          return null;
        }

        return characterRepo.get(subject.id);
      }
    });

    return {
      db,
      characterSchemaValidator,
      characterRepo,
      resolutionService,
      resourceService,
      effectService,
      recoveryService,
      cadenceService
    };
  } catch (error) {
    closeExampleDatabase(db);
    throw error;
  }
}

function matchesExpectedFields(actual: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== 'object') {
    return Object.is(actual, expected);
  }

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      return false;
    }

    return expected.every((expectedItem, index) =>
      matchesExpectedFields(actual[index], expectedItem)
    );
  }

  if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) {
    return false;
  }

  return Object.entries(expected).every(([key, value]) =>
    matchesExpectedFields((actual as Record<string, unknown>)[key], value)
  );
}

function asRecord(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

async function runSingleExample(
  system: LoadedSystemModule,
  example: ModuleExample
): Promise<ModuleExampleRunResult> {
  let runtime: ExampleRuntime | undefined;

  try {
    runtime = createExampleRuntime(system, example.characters);

    switch (example.kind) {
      case 'character': {
        const validatedSheet = runtime.characterSchemaValidator.validate(example.request.sheet);

        return {
          id: example.id,
          kind: example.kind,
          ok: matchesExpectedFields(validatedSheet, example.expect),
          expected: example.expect,
          actual: validatedSheet
        };
      }
      case 'resolution': {
        const method = example.request.method;
        const payload = asRecord(example.request.payload);

        const result =
          method === 'check'
            ? runtime.resolutionService.resolveCheck(payload as never)
            : method === 'save'
              ? runtime.resolutionService.resolveSave(payload as never)
              : method === 'attack'
                ? runtime.resolutionService.resolveAttack(payload as never)
                : runtime.resolutionService.resolveContest(payload as never);

        return {
          id: example.id,
          kind: example.kind,
          ok: matchesExpectedFields(result, example.expect),
          expected: example.expect,
          actual: result as Record<string, unknown>
        };
      }
      case 'resource': {
        const payload = asRecord(example.request.payload);
        const method = example.request.method;

        const result =
          method === 'spend'
            ? runtime.resourceService.spendResource({
                characterId: String(payload.characterId),
                resourceId: String(payload.resourceId),
                amount: Number(payload.amount),
                reasonCode: String(payload.reasonCode)
              })
            : method === 'restore'
              ? runtime.resourceService.restoreResource({
                  characterId: String(payload.characterId),
                  resourceId: String(payload.resourceId),
                  amount: Number(payload.amount),
                  reasonCode: String(payload.reasonCode)
                })
              : runtime.resourceService.setResourceValue({
                  characterId: String(payload.characterId),
                  resourceId: String(payload.resourceId),
                  value: Number(payload.value),
                  reasonCode: String(payload.reasonCode)
                });

        return {
          id: example.id,
          kind: example.kind,
          ok: matchesExpectedFields(result, example.expect),
          expected: example.expect,
          actual: result as Record<string, unknown>
        };
      }
      case 'effect': {
        const payload = asRecord(example.request.payload);
        const method = example.request.method;

        const result =
          method === 'remove'
            ? runtime.effectService.removeEffect({
                effectStateId: String(payload.effectStateId),
                reasonCode: String(payload.reasonCode)
              })
            : runtime.effectService.applyEffect({
                characterId: String(payload.characterId),
                effectId: String(payload.effectId),
                reasonCode: String(payload.reasonCode),
                state: asRecord(payload.state)
              });

        return {
          id: example.id,
          kind: example.kind,
          ok: matchesExpectedFields(result, example.expect),
          expected: example.expect,
          actual: result as Record<string, unknown>
        };
      }
      case 'recovery': {
        const payload = asRecord(example.request.payload);
        const result = runtime.recoveryService.applyRecovery({
          characterId: String(payload.characterId),
          recoveryId: String(payload.recoveryId),
          context: payload.context,
          reasonCode: String(payload.reasonCode)
        });

        return {
          id: example.id,
          kind: example.kind,
          ok: matchesExpectedFields(result, example.expect),
          expected: example.expect,
          actual: result as Record<string, unknown>
        };
      }
      case 'cadence': {
        const result = await runtime.cadenceService.execute(example.request.command);

        return {
          id: example.id,
          kind: example.kind,
          ok: matchesExpectedFields(result, example.expect),
          expected: example.expect,
          actual: result as Record<string, unknown>
        };
      }
      default: {
        const _never: never = example;
        throw new Error(`Unsupported example kind: ${String(_never)}`);
      }
    }
  } finally {
    closeExampleDatabase(runtime?.db);
  }
}

export async function runModuleExamples(
  system: LoadedSystemModule,
  examplesDir: string,
  examples = loadModuleExamples(examplesDir)
) {
  const results: ModuleExampleRunResult[] = [];

  for (const example of examples) {
    try {
      results.push(await runSingleExample(system, example));
    } catch (error) {
      results.push({
        id: example.id,
        kind: example.kind,
        ok: false,
        expected: example.expect,
        actual: {
          error: {
            message: toMessage(error)
          }
        }
      });
    }
  }

  return results;
}
