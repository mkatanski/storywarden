import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildTurnExplanationDossier, serializeTurnExplanation } from '../audit/explain-turn.js';
import { collectOwnerAuditEntries, serializeOwnerAudit } from '../audit/turn-audit.js';
import type { AuditEventEntry, OwnerAuditEntry } from '../audit/types.js';
import type { PackScopedRef } from '../capabilities/types.js';
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import { loadConfig } from '../config/env.js';
import { createLocalStudio } from './studio.js';
import type { AppConfig, PlayMode } from '../core/types.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCharacterDerivedStateRepository } from '../db/repositories/character-derived-state-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createEncounterEntityRepository } from '../db/repositories/encounter-entity-repository.js';
import { createOwnedItemRepository } from '../db/repositories/owned-item-repository.js';
import { createPreparedPowerRepository } from '../db/repositories/prepared-power-repository.js';
import { createRuntimeSubjectEffectRepository } from '../db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../db/repositories/runtime-subject-resource-repository.js';
import { createCadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import { createExplanationRepository } from '../db/repositories/explanation-repository.js';
import { createNarrativeConsequenceRepository } from '../db/repositories/narrative-consequence-repository.js';
import { createNarrativeRefRepository } from '../db/repositories/narrative-ref-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../db/repositories/pending-narrative-influence-repository.js';
import { createPolicyVersionRepository } from '../db/repositories/policy-version-repository.js';
import { createProgressionRepository } from '../db/repositories/progression-repository.js';
import { createRelationshipStateRepository } from '../db/repositories/relationship-state-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { createNarrativeThreadRepository } from '../db/repositories/narrative-thread-repository.js';
import { createTurnRepository } from '../db/repositories/turn-repository.js';
import { createCharacterCreationService } from '../characters/creation-service.js';
import { createCharacterStateProjectionService } from '../character-state/projection-service.js';
import { createEffectStateService } from '../character-state/effect-state-service.js';
import { createRecoveryService } from '../character-state/recovery-service.js';
import { createResourceStateService } from '../character-state/resource-state-service.js';
import { createCharacterService } from '../characters/service.js';
import {
  assertAdvancementDerivedStateLookupConfigured,
  createAdvancementDerivedStateService
} from '../advancement-derived-state/service.js';
import { rebuildCharacterDerivedStateIfStale } from '../advancement-derived-state/runtime-repair.js';
import { createCheckpointService } from '../engine/checkpoints.js';
import { createNarrativeToolAdapter } from '../engine/narrative-tool-adapter.js';
import { createRuntimeToolAdapter } from '../engine/runtime-tool-adapter.js';
import { bridgeToolRegistries, createLegacyToolRegistry } from '../engine/tool-registry.js';
import type { ToolContext } from '../tools/context.js';
import { createToolRegistry, type ToolRegistry } from '../tools/registry.js';
import { assertSafePathSegment } from '../filesystem/path-segment.js';
import { createCodexGmRuntime } from '../gm/codex-gm.js';
import type { GmLifecycleContext, GmRunContext, GmRuntime } from '../gm/types.js';
import { buildContextPacket } from '../memory/context-packet.js';
import { createEventLog } from '../memory/event-log.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';
import { createNarrativeRefResolver } from '../narrative-state/ref-resolver.js';
import { createNarrativeStateService } from '../narrative-state/service.js';
import { createNarrativeContextService } from '../narrative-state/context-service.js';
import { createEntityInstantiationService } from '../entity-instantiation/service.js';
import { createOwnedRuntimeCollectionsService } from '../owned-runtime-collections/service.js';
import type { OwnedItemInstance } from '../owned-runtime-collections/types.js';
import { buildDefaultCampaignPolicyFileContents } from '../policy/default-policy.js';
import { loadCampaignPolicy } from '../policy/policy-loader.js';
import { buildGmEnginePolicy, buildGmPolicySummary } from '../policy/policy-summary.js';
import { createPolicyService } from '../policy/policy-service.js';
import { resolvePromptBundle } from '../prompts/prompt-resolver.js';
import { createResolutionService } from '../resolution/service.js';
import type { ResolutionResult } from '../resolution/types.js';
import { createRulesPackFromModule } from '../rules/rules-pack.js';
import { createRulesService } from '../rules/rules-service.js';
import {
  appendRecap,
  buildCheckpointSnapshot,
  coerceSceneState,
  DEFAULT_SCENE_STATE,
  listCheckpointLabels,
  listRecentDialogue
} from '../session/support.js';
import { parseCommand } from '../terminal/commands.js';
import { promiseTry } from '../core/promise-try.js';

type SessionInputResult = {
  output: string;
  checkpoint?: { id: string; label: string };
};

type EnvInput = Record<string, string | undefined>;

type TurnHelpers = {
  registry: ToolRegistry;
};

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
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: {
    isItemAssignmentLegal?: (input: {
      character: Record<string, unknown>;
      item: OwnedItemInstance;
    }) => boolean;
    isPreparationLegal?: (input: {
      character: Record<string, unknown>;
      powerRef: PackScopedRef;
      preparedPowerRefs?: PackScopedRef[];
      grantedPowerRefs?: PackScopedRef[];
    }) => boolean;
  };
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
  runNarration?: (input: string, context: GmRunContext, helpers: TurnHelpers) => Promise<string>;
  runLifecycleNarration?: (
    input: string,
    context: GmLifecycleContext,
    helpers: TurnHelpers
  ) => Promise<string>;
  sessionId?: string;
  sessionTitle?: string;
};

type PersistedCampaignConfig = {
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
};

const DEFAULT_CAMPAIGN_ID = 'default-campaign';
const DEFAULT_CAMPAIGN_NAME = 'Local Campaign';
const DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID = 'example-fantasy';
const DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION = '0.2.0';
const DEFAULT_CAMPAIGN_LOCALE = 'en';
const DEFAULT_CAMPAIGN_POLICY_VERSION = 1;
const SYSTEMS_ROOT = fileURLToPath(new URL('../../systems/', import.meta.url));
const DEFAULT_PROMPT_FRAGMENTS = ['gm_contract', 'gm_narration', 'rules_rulings'];
const DEFAULT_SESSION_TITLE = 'Current Session';
const NARRATIVE_CONTEXT_CATEGORY_LIMIT = 3;

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

function buildRulesContext(
  rules: ReturnType<typeof createRulesService>,
  input: string,
  packId: string
) {
  const directHits = rules.search(input, { packId }).slice(0, 5);

  if (directHits.length > 0) {
    return directHits;
  }

  const hits = new Map<string, { title: string; text: string }>();
  const keywords = input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((part) => part.length >= 4);

  for (const keyword of keywords) {
    for (const hit of rules.search(keyword, { packId }).slice(0, 2)) {
      hits.set(`${hit.title}:${hit.text}`, {
        title: hit.title,
        text: hit.text
      });
    }

    if (hits.size >= 5) {
      break;
    }
  }

  return Array.from(hits.values()).slice(0, 5);
}

function buildAuditOutput(entries: Array<AuditEventEntry | OwnerAuditEntry>) {
  const entriesToSerialize = collectOwnerAuditEntries(entries);

  return serializeOwnerAudit(entriesToSerialize);
}

function failTurnSafely(
  turns: ReturnType<typeof createTurnRepository>,
  input: {
    turnId: string;
    playerInputEventId?: number | null;
    gmResponseEventId?: number | null;
  },
  originalError: unknown
): never {
  try {
    turns.fail({
      id: input.turnId,
      playerInputEventId: input.playerInputEventId,
      gmResponseEventId: input.gmResponseEventId
    });
  } catch {
    // Preserve the original failure; turn failure is best-effort cleanup.
  }

  throw originalError;
}

function serializeTurnExplanationForSession(
  turns: ReturnType<typeof createTurnRepository>,
  explanations: ReturnType<typeof createExplanationRepository>,
  sessionId: string,
  selector: string,
  currentActivePolicyVersion: number
) {
  const turn =
    selector === 'latest'
      ? turns.getLatestForSession(sessionId)
      : (() => {
          const selectedTurn = turns.get(selector);

          if (!selectedTurn || selectedTurn.sessionId !== sessionId) {
            return null;
          }

          return selectedTurn;
        })();

  if (!turn) {
    return serializeTurnExplanation(null);
  }

  const dossier = buildTurnExplanationDossier({
    turn,
    currentActivePolicyVersion,
    explanations: collectOwnerAuditEntries(explanations.listByTurn(turn.id))
  });

  return serializeTurnExplanation(dossier);
}

function resolutionEventVisibility(result: ResolutionResult) {
  return result.rollVisibility === 'hidden' || result.target.visibility === 'hidden'
    ? 'gm_hidden'
    : 'public';
}

function createLiveDatabase(config: AppConfig, options?: LiveSessionOptions) {
  const dataDir = path.resolve(options?.dataDir ?? config.dataDir);
  return {
    dataDir,
    dataFile: path.join(dataDir, 'codex-dm.sqlite')
  };
}

function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

function buildCampaignDir(dataDir: string, campaignId: string) {
  return path.join(dataDir, 'campaigns', assertSafePathSegment(campaignId, 'campaignId'));
}

function ensureCampaignPolicyFile(input: { campaignDir: string; locale: string; version: number }) {
  const policyDir = path.join(input.campaignDir, 'policy');
  const policyFile = path.join(policyDir, `policy.v${input.version}.yaml`);

  if (fs.existsSync(policyFile)) {
    return policyFile;
  }

  fs.mkdirSync(policyDir, { recursive: true });
  fs.writeFileSync(
    policyFile,
    buildDefaultCampaignPolicyFileContents({
      locale: input.locale,
      version: input.version
    }),
    'utf8'
  );

  return policyFile;
}

function loadCampaignRuntimeResources(input: {
  campaign: PersistedCampaignConfig;
  campaignId: string;
  dataDir: string;
}) {
  const campaignDir = buildCampaignDir(input.dataDir, input.campaignId);
  const systemRoot = resolveContainedPath(
    SYSTEMS_ROOT,
    input.campaign.systemModuleId,
    input.campaign.systemModuleVersion
  );
  const system = loadSystemModule(pathToFileURL(systemRoot));

  const policy = loadCampaignPolicy({
    campaignDir: toDirectoryUrl(campaignDir),
    version: input.campaign.activePolicyVersion
  });

  return {
    policy,
    enginePolicy: buildGmEnginePolicy(policy),
    policySummary: buildGmPolicySummary(policy),
    promptBundle: resolvePromptBundle({
      campaignDir: toDirectoryUrl(campaignDir),
      locale: policy.engine.locale,
      modulePromptsRoot: toDirectoryUrl(system.promptsRoot),
      defaultLocale: system.defaultLocale,
      fragments: DEFAULT_PROMPT_FRAGMENTS
    }),
    system
  };
}

export function createLiveSession(env: EnvInput, options: LiveSessionOptions = {}) {
  const config: AppConfig = loadConfig(env);
  const { dataDir, dataFile } = createLiveDatabase(config, options);

  const db = createDatabase(dataFile);

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const encounterEntities = createEncounterEntityRepository(db);
  const ownedItems = createOwnedItemRepository(db);
  const preparedPowers = createPreparedPowerRepository(db);
  const runtimeSubjectResources = createRuntimeSubjectResourceRepository(db);
  const runtimeSubjectEffects = createRuntimeSubjectEffectRepository(db);
  const progression = createProgressionRepository(db);
  const cadenceState = createCadenceStateRepository(db);
  const sessions = createSessionRepository(db);
  const checkpointService = createCheckpointService(db);
  const eventLog = createEventLog(db);
  const turns = createTurnRepository(db);
  const explanations = createExplanationRepository(db);
  const narrativeRefs = createNarrativeRefRepository(db);
  const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);
  const relationships = createRelationshipStateRepository(db);
  const narrativeConsequences = createNarrativeConsequenceRepository(db);
  const narrativeThreads = createNarrativeThreadRepository(db);
  const policyVersions = createPolicyVersionRepository(db);
  const rules = createRulesService(db);
  const campaignId = assertSafePathSegment(options.campaignId ?? DEFAULT_CAMPAIGN_ID, 'campaignId');
  const playMode = options.playMode ?? 'solo';
  const sessionId = options.sessionId ?? defaultSessionIdForCampaign(campaignId);
  const existingCampaign = campaigns.get(campaignId);
  const studio = createLocalStudio(env, {
    campaignId,
    campaignName: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    dataDir,
    generateDraft: options.generateDraft,
    playMode
  });

  campaigns.ensure({
    id: campaignId,
    name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode,
    systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION,
    locale: DEFAULT_CAMPAIGN_LOCALE,
    activePolicyVersion: DEFAULT_CAMPAIGN_POLICY_VERSION
  });

  const persistedCampaign = campaigns.get(campaignId);
  const campaignDir = buildCampaignDir(dataDir, campaignId);

  if (!persistedCampaign) {
    throw new Error(`Missing campaign after initialization: ${campaignId}`);
  }
  const activeCampaign = persistedCampaign;
  if (!existingCampaign) {
    ensureCampaignPolicyFile({
      campaignDir,
      locale: activeCampaign.locale,
      version: activeCampaign.activePolicyVersion
    });
  }
  const initialResources = loadCampaignRuntimeResources({
    campaign: activeCampaign,
    campaignId,
    dataDir
  });
  assertAdvancementDerivedStateLookupConfigured({
    system: initialResources.system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    consumer: 'createLiveSession'
  });
  const characterDerivedState = createCharacterDerivedStateRepository(db);
  const advancementDerivedStateService = initialResources.system.advancementDerivedActorState
    ? createAdvancementDerivedStateService({
        system: initialResources.system,
        repo: characterDerivedState
      })
    : undefined;
  const transaction = <T>(work: () => T) => db.transaction(work)();
  const projectionService = createCharacterStateProjectionService({
    resourceRepo: runtimeSubjectResources,
    effectRepo: runtimeSubjectEffects,
    resources: initialResources.system.resources,
    effects: initialResources.system.effects
  });
  const resourceStateService = createResourceStateService({
    resourceRepo: runtimeSubjectResources,
    resources: initialResources.system.resources.resources
  });
  const effectStateService = createEffectStateService({
    effectRepo: runtimeSubjectEffects,
    effectDefinitions: initialResources.system.effects.effects
  });
  const getScopedRuntimeCharacter = (characterId: string) => {
    const character = characters.get(characterId);

    if (
      !character ||
      character.campaignId !== campaignId ||
      character.systemModuleId !== activeCampaign.systemModuleId ||
      character.systemModuleVersion !== activeCampaign.systemModuleVersion
    ) {
      throw new Error(`Character not found: ${characterId}`);
    }

    return character;
  };
  const listGrantedPowerRefs = (owner: { kind: 'character'; id: string }) => {
    const derivedState = advancementDerivedStateService?.get(owner.id);

    if (!derivedState) {
      return [];
    }

    return derivedState.document.outputs.flatMap((output) =>
      output.kind === 'access_ref' ? [output.ref] : []
    );
  };
  const ownedRuntimeCollections = createOwnedRuntimeCollectionsService({
    ownedItems,
    preparedPowers,
    listGrantedPowerRefs,
    validateItemLocation: options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal
      ? ({ owner, item, location, assignmentKey }) => {
          const character = getScopedRuntimeCharacter(owner.id);
          const nextItem = {
            ...item,
            location,
            ...(location === 'carried'
              ? { assignmentKey: undefined }
              : assignmentKey !== undefined
                ? { assignmentKey }
                : {})
          };

          if (
            !options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal?.({
              character,
              item: nextItem
            })
          ) {
            throw new Error(
              `Illegal item assignment for ${item.itemRef.kind}:${item.itemRef.id} at ${location}`
            );
          }
        }
      : undefined,
    validatePreparedPower: options.ownedRuntimeCollectionsLookup?.isPreparationLegal
      ? ({ owner, powerRef, grantedPowerRefs, preparedPowerRefs }) => {
          const character = getScopedRuntimeCharacter(owner.id);

          if (
            !options.ownedRuntimeCollectionsLookup?.isPreparationLegal?.({
              character,
              powerRef,
              grantedPowerRefs,
              preparedPowerRefs
            })
          ) {
            throw new Error(`Illegal power preparation: ${powerRef.kind}:${powerRef.id}`);
          }
        }
      : undefined
  });
  const buildRuntimeCollectionsView = (characterId: string) => {
    const owner = { kind: 'character' as const, id: characterId };

    return {
      ownedItems: ownedRuntimeCollections.listOwnedItems(owner).map((item) => ({
        itemRef: item.itemRef,
        location: item.location,
        ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
      })),
      preparedPowerRefs: ownedRuntimeCollections
        .listPowerState(owner)
        .prepared.map((prepared) => prepared.powerRef)
    };
  };
  const rulesPack = createRulesPackFromModule(initialResources.system);
  const rulesPackId = rulesPack.id;
  const entityInstantiation = createEntityInstantiationService({
    entities: encounterEntities,
    resolveBlueprint: (blueprintRef) => {
      const record = rules.getCompendiumEntry({
        packId: rulesPackId,
        kind: blueprintRef.kind,
        idOrName: blueprintRef.id
      });

      if (!record) {
        throw new Error(`Encounter blueprint not found: ${blueprintRef.kind}:${blueprintRef.id}`);
      }

      return {
        name: record.name,
        summary: [record.summary],
        moduleState:
          record.data && typeof record.data === 'object' && !Array.isArray(record.data)
            ? (record.data as Record<string, unknown>)
            : {}
      };
    },
    seedSubjectState: () => undefined,
    removeCombatantsForSubject: (subject) => {
      const entity = encounterEntities.get(subject.id);

      if (!entity) {
        return [];
      }

      const encounter = cadenceState.getEncounter(entity.encounterId);

      if (!encounter) {
        return [];
      }

      const combatants = cadenceState.listEncounterCombatants(entity.encounterId);
      const removedCombatantIds = combatants
        .filter(
          (combatant) =>
            combatant.subject.kind === subject.kind && combatant.subject.id === subject.id
        )
        .map((combatant) => combatant.combatantId);

      if (removedCombatantIds.length === 0) {
        return [];
      }

      cadenceState.replaceCombatants(
        entity.encounterId,
        combatants.filter((combatant) => !removedCombatantIds.includes(combatant.combatantId))
      );

      for (const combatantId of removedCombatantIds) {
        cadenceState.replaceCombatantSlots(entity.encounterId, combatantId, []);
      }

      if (
        encounter.activeCombatantId &&
        removedCombatantIds.includes(encounter.activeCombatantId)
      ) {
        cadenceState.upsertEncounter({
          ...encounter,
          activeCombatantId: null
        });
      }

      return removedCombatantIds;
    },
    clearResources: (subject) => {
      runtimeSubjectResources.deleteBySubject(subject);
    },
    clearEffects: (subject) => {
      runtimeSubjectEffects.deleteBySubject(subject);
    }
  });
  const recoveryService = createRecoveryService({
    recoveries: initialResources.system.resources.recoveries,
    resourceDefinitions: initialResources.system.resources.resources,
    effectDefinitions: initialResources.system.effects.effects,
    resourceService: resourceStateService,
    effectService: effectStateService,
    transaction
  });
  const policyService = createPolicyService({
    campaignDir,
    campaignId,
    sessionId,
    campaigns,
    policyVersions,
    eventLog
  });
  const characterService = createCharacterService({
    dataDir,
    repo: characters,
    transaction,
    projectionService,
    advancementDerivedStateService,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollections,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
      ? {
          isItemAssignmentLegal: ({ character, item }) =>
            options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal?.({
              character,
              item
            }) ?? true,
          isPreparationLegal: ({ character, powerRef }) =>
            options.ownedRuntimeCollectionsLookup?.isPreparationLegal?.({
              character,
              powerRef
            }) ?? true
        }
      : undefined,
    system: initialResources.system
  });
  let activeRuntimeTurnMetadata: { turnId: string; policyVersionId: number } | null = null;
  const runtimeToolAdapter = createRuntimeToolAdapter({
    campaignId,
    entityInstantiation,
    effectRepo: runtimeSubjectEffects,
    effectStateService,
    eventLog,
    getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined,
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    resourceRepo: runtimeSubjectResources,
    resourceStateService,
    recoveryService,
    sessionId,
    systemModuleId: activeCampaign.systemModuleId,
    systemModuleVersion: activeCampaign.systemModuleVersion,
    characters,
    ownedRuntimeCollections,
    transaction
  });
  const getScopedResolutionCharacter = (id: string) => {
    const character = characters.get(id);

    if (
      !character ||
      character.campaignId !== campaignId ||
      character.systemModuleId !== activeCampaign.systemModuleId ||
      character.systemModuleVersion !== activeCampaign.systemModuleVersion
    ) {
      return null;
    }

    return character;
  };
  const resolutionService = createResolutionService({
    profiles: initialResources.system.resolution?.profiles ?? [],
    getSubject: (subject) => {
      if (subject.kind === 'character') {
        return getScopedResolutionCharacter(subject.id);
      }

      const entity = encounterEntities.get(subject.id);

      if (!entity || entity.status !== 'active') {
        return null;
      }

      return {
        moduleSheet: entity.moduleState,
        derivedCache: {}
      };
    }
  });
  const creationService = createCharacterCreationService({
    system: initialResources.system,
    suggest: options.generateCharacterSuggestion ?? (() => Promise.resolve({}))
  });
  let activeCharacterDraft: Awaited<ReturnType<typeof creationService.startDraft>> | null = null;
  const isScopedCharacter = (
    character: ReturnType<typeof characters.get>
  ): character is NonNullable<ReturnType<typeof characters.get>> =>
    !!character &&
    character.campaignId === campaignId &&
    character.systemModuleId === activeCampaign.systemModuleId &&
    character.systemModuleVersion === activeCampaign.systemModuleVersion;
  const assertScopedCharacter = (characterId: string) => {
    const character = characters.get(characterId);

    if (!isScopedCharacter(character)) {
      throw new Error(`Character not found: ${characterId}`);
    }

    return character;
  };
  const listScopedCharacterSummaries = () =>
    characters
      .listSummaries(campaignId)
      .filter((summary) => isScopedCharacter(characters.get(summary.id)));
  const cadenceDefinitions = initialResources.system.cadence?.definitions ?? {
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
  const cadenceService = createCadenceService({
    sessionId,
    progression,
    cadenceState,
    projector: cadenceProjector,
    cadenceDefinitions,
    eventLog,
    listCharacterIds: () => listScopedCharacterSummaries().map((summary) => summary.id),
    effectService: {
      evaluateEffectExpiry: ({ subject, context }) =>
        subject.kind === 'character'
          ? effectStateService.evaluateEffectExpiry({
              characterId: subject.id,
              context
            })
          : {
              expiringEffectIds: [],
              durationUpdates: []
            },
      expireEffects: (input) => effectStateService.expireEffects(input)
    },
    recoveryService: {
      applyRecovery: ({ subject, recoveryId, context, reasonCode }) => {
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
    },
    getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined,
    transaction
  });
  const narrativeContextService = createNarrativeContextService({
    campaignId,
    relationships,
    consequences: narrativeConsequences,
    threads: narrativeThreads
  });
  const narrativeRefResolver = createNarrativeRefResolver({
    campaignId,
    campaigns,
    characters,
    narrativeRefs
  });
  const narrativeStateService = createNarrativeStateService({
    campaignId,
    definitions: initialResources.system.narrative?.definitions,
    resolver: narrativeRefResolver,
    refs: narrativeRefs,
    relationships,
    consequences: narrativeConsequences,
    threads: narrativeThreads
  });
  const narrativeToolAdapter = createNarrativeToolAdapter({
    campaignId,
    eventLog,
    explanations,
    pendingNarrativeInfluences,
    narrativeStateService,
    sessionId,
    transaction,
    getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined
  });

  function getFirstRuntimeCharacterId() {
    for (const { id } of characters.listByCampaign(campaignId)) {
      if (isScopedCharacter(characters.get(id))) {
        return id;
      }
    }

    return null;
  }

  function getCharacterDisplayName(characterId: string) {
    return (
      listScopedCharacterSummaries().find((summary) => summary.id === characterId)?.displayName ??
      characterId
    );
  }

  function commitCharacterReconciliation<
    T extends { characterId: string; reconciliation: unknown }
  >(work: () => T, appendEvents: (result: T) => void) {
    return transaction(() => {
      const result = work();
      appendEvents(result);
      return result;
    });
  }

  function reconciliationChanged(reconciliation: {
    initializedResources: string[];
    clampedResources: Array<unknown>;
    maxValueChangedResources: Array<unknown>;
    visibilityChangedResources: Array<unknown>;
  }) {
    return (
      reconciliation.initializedResources.length > 0 ||
      reconciliation.clampedResources.length > 0 ||
      reconciliation.maxValueChangedResources.length > 0 ||
      reconciliation.visibilityChangedResources.length > 0
    );
  }

  function persistCompletedCharacterDraft(
    draft: Awaited<ReturnType<typeof creationService.startDraft>>
  ) {
    const { characterId } = commitCharacterReconciliation(
      () =>
        characterService.persistCompletedDraft({
          campaignId,
          draft
        }),
      ({ characterId, reconciliation }) => {
        eventLog.append(sessionId, 'character_created', {
          characterId,
          draftId: draft.draftId
        });
        runtimeToolAdapter.appendCharacterStateReconciledEvent({
          characterId,
          reconciliation
        });
      }
    );

    return characterId;
  }

  sessions.ensure({
    id: sessionId,
    campaignId,
    title: options.sessionTitle ?? DEFAULT_SESSION_TITLE
  });

  const persistedSession = sessions.get(sessionId);

  if (!persistedSession) {
    throw new Error(`Missing session after initialization: ${sessionId}`);
  }

  if (persistedSession.campaignId !== campaignId) {
    throw new Error(
      `Session ${sessionId} already belongs to campaign ${persistedSession.campaignId}`
    );
  }

  if (!sessions.getSceneState(sessionId)) {
    sessions.setSceneState(sessionId, DEFAULT_SCENE_STATE);
  }

  narrativeToolAdapter.drainPendingNarrativeInfluencesForSession(sessionId);

  transaction(() => {
    for (const { id } of characters.listByCampaign(campaignId)) {
      const character = characters.get(id);

      if (!character) {
        continue;
      }

      if (
        character.systemModuleId !== activeCampaign.systemModuleId ||
        character.systemModuleVersion !== activeCampaign.systemModuleVersion
      ) {
        continue;
      }

      const repaired = rebuildCharacterDerivedStateIfStale({
        character,
        advancementDerivedStateService,
        advancementDerivedStateLookup: options.advancementDerivedStateLookup,
        runtimeCollections: buildRuntimeCollectionsView(character.id),
        characterRepo: characters,
        mappings: initialResources.system.character.mappings
      });

      const reconciliation = projectionService.reconcileCharacterState({
        character: repaired.character,
        trigger: 'startup'
      });

      if (!reconciliationChanged(reconciliation)) {
        continue;
      }

      runtimeToolAdapter.appendCharacterStateReconciledEvent({
        characterId: character.id,
        reconciliation
      });
    }
  });

  rules.indexPack(rulesPack);

  function loadCurrentCampaignRuntimeResources() {
    const campaign = campaigns.get(campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${campaignId}`);
    }

    return loadCampaignRuntimeResources({
      campaign,
      campaignId,
      dataDir
    });
  }

  const saveCheckpoint = (label: string) =>
    promiseTry(() => {
      const session = sessions.get(sessionId);
      const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
      const snapshot = buildCheckpointSnapshot({
        campaignId,
        recap: session?.recap ?? '',
        scene,
        sessionId,
        sessions: {
          ...sessions,
          listCharacterSummaries: () => listScopedCharacterSummaries()
        },
        events: eventLog
      });
      const checkpointId = checkpointService.save(label, snapshot);

      eventLog.append(sessionId, 'checkpoint_saved', {
        checkpointId,
        label
      });

      return checkpointId;
    });

  const toolContext: ToolContext = {
    campaignId,
    sessionId,
    systemModuleId: activeCampaign.systemModuleId,
    systemModuleVersion: activeCampaign.systemModuleVersion,
    rulesPackId,
    turnContextAvailable: true,
    transaction,
    eventLog,
    getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined,
    characters,
    resourceRepo: runtimeSubjectResources,
    effectRepo: runtimeSubjectEffects,
    resourceStateService,
    effectStateService,
    recoveryService,
    ownedRuntimeCollections,
    entityInstantiation,
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    explanations,
    pendingNarrativeInfluences,
    narrativeStateService,
    rules,
    sessions,
    checkpoints: checkpointService,
    saveCheckpoint,
    listScopedCharacterSummaries,
    characterService,
    cadenceService,
    resolutionService
  };

  const legacyRegistry = createLegacyToolRegistry({
    lookupRule: (query) =>
      promiseTry(() => {
        const hits = rules.search(query, { packId: rulesPackId }).slice(0, 5);

        eventLog.append(sessionId, 'rules_lookup', { query });

        return hits;
      }),
    getCompendiumEntry: (input) =>
      promiseTry(() =>
        rules.getCompendiumEntry({
          packId: rulesPackId,
          kind: input.kind,
          idOrName: input.idOrName
        })
      ),
    searchCompendium: (input) =>
      promiseTry(() =>
        rules.searchCompendium({
          packId: rulesPackId,
          kind: input.kind,
          query: input.query,
          filters: input.filters
        })
      ),
    getRelatedCompendium: (input) =>
      promiseTry(() =>
        rules.getRelated({
          packId: rulesPackId,
          ref: input.ref,
          direction: input.direction,
          relationshipKinds: input.relationshipKinds,
          targetKinds: input.targetKinds,
          limit: input.limit
        })
      ),
    buildPlayRulesBundle: (input) =>
      promiseTry(() =>
        rules.buildPlayBundle({
          packId: rulesPackId,
          recipeId: input.recipeId,
          focusRefs: input.focusRefs
        })
      ),
    loadScene: () => promiseTry(() => sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE),
    saveScene: (input) =>
      promiseTry(() => {
        const current = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
        const next = coerceSceneState(input as Record<string, unknown>, current);

        sessions.setSceneState(sessionId, next);
        eventLog.append(sessionId, 'scene_updated', next);
      }),
    saveCheckpoint,
    loadCheckpoint: (checkpointId) => promiseTry(() => checkpointService.load(checkpointId)),
    listCharacters: () => promiseTry(() => listScopedCharacterSummaries()),
    exportCharacter: ({ characterId }) =>
      promiseTry(() => {
        assertScopedCharacter(characterId);
        return characterService.exportCharacter({
          campaignId,
          characterId
        });
      }),
    reloadCharacter: ({ characterId }) =>
      promiseTry(() => {
        assertScopedCharacter(characterId);
        commitCharacterReconciliation(
          () => ({
            characterId,
            ...characterService.reloadCharacter({
              campaignId,
              characterId
            })
          }),
          ({ characterId, reconciliation }) => {
            runtimeToolAdapter.appendCharacterStateReconciledEvent({
              characterId,
              reconciliation
            });
          }
        );
        return { ok: true as const };
      }),
    getCadenceState: () => promiseTry(() => cadenceService.getCadenceState()),
    executeCadence: async (command) => cadenceService.execute(command),
    ...runtimeToolAdapter.handlers,
    ...narrativeToolAdapter.handlers,
    resolveCheck: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveCheck(input);
        eventLog.append(
          sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      }),
    resolveSave: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveSave(input);
        eventLog.append(
          sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      }),
    resolveAttack: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveAttack(input);
        eventLog.append(
          sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      }),
    resolveContest: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveContest(input);
        eventLog.append(
          sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      })
  });
  const registry = bridgeToolRegistries(createToolRegistry(toolContext), legacyRegistry);

  const gmRuntime =
    options.runNarration && options.runLifecycleNarration
      ? null
      : (options.createGmRuntime ?? createCodexGmRuntime)(config, {
          campaignId,
          dataDir,
          sessionId,
          systemModuleId: activeCampaign.systemModuleId,
          systemModuleVersion: activeCampaign.systemModuleVersion
        });
  // gmRuntime is only null when both narration callbacks are injected, so the fallbacks below
  // that need it are never used in that case.
  const requireGmRuntime = () => {
    if (!gmRuntime) {
      throw new Error('GM runtime is not available when narration callbacks are injected');
    }

    return gmRuntime;
  };
  const injectedRunNarration = options.runNarration;
  const runNarration =
    injectedRunNarration ??
    (async (input: string, context: GmRunContext) => {
      return requireGmRuntime().runTurn(input, context);
    });
  const runLifecycleNarration =
    options.runLifecycleNarration ??
    (injectedRunNarration
      ? async (input: string, context: GmLifecycleContext, helpers: TurnHelpers) => {
          const policyVersionId = campaigns.get(campaignId)?.activePolicyVersion ?? 1;

          return injectedRunNarration(
            input,
            {
              ...context,
              turnId: `lifecycle:${context.lifecycleKind}:${context.openingKind ?? 'default'}`,
              policyVersionId
            },
            helpers
          );
        }
      : async (input: string, context: GmLifecycleContext) => {
          return requireGmRuntime().runLifecycle(input, context);
        });

  function buildNarrationContext(input: {
    prompt: string;
    recap: string;
    turnId: string;
    policyVersionId: number;
  }): GmRunContext {
    const runtimeResources = loadCurrentCampaignRuntimeResources();
    const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
    const party = listScopedCharacterSummaries();

    return {
      sessionId,
      turnId: input.turnId,
      policyVersionId: input.policyVersionId,
      playMode,
      checkpointLabels: listCheckpointLabels(eventLog, sessionId, 20),
      contextPacket: buildContextPacket({
        rules: buildRulesContext(rules, input.prompt, rulesPackId),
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
        recap: input.recap,
        dialogue: listRecentDialogue(eventLog, sessionId, 8),
        enginePolicy: runtimeResources.enginePolicy,
        policySummary: runtimeResources.policySummary
      }),
      enginePolicy: runtimeResources.enginePolicy,
      policySummary: runtimeResources.policySummary,
      promptBundle: runtimeResources.promptBundle
    };
  }

  function buildLifecycleContext(input: {
    recap: string;
    lifecycleKind: 'session_opening' | 'session_wrap_up';
    openingKind?: 'new_session' | 'resume';
  }): GmLifecycleContext {
    const runtimeResources = loadCurrentCampaignRuntimeResources();
    const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
    const party = listScopedCharacterSummaries();

    return {
      sessionId,
      lifecycleKind: input.lifecycleKind,
      openingKind: input.openingKind,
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
        recap: input.recap,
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
    };
  }

  async function runSessionOpening(
    openingKind: 'new_session' | 'resume'
  ): Promise<SessionInputResult> {
    const session = sessions.get(sessionId);

    if (!session) {
      throw new Error(`Missing session: ${sessionId}`);
    }

    eventLog.append(sessionId, 'session_opening_started', { openingKind });

    try {
      const prompt = [
        openingKind === 'resume'
          ? 'Reconnect to the already-open session and brief the player before their next move.'
          : 'Open the next session of the campaign and set the immediate situation.'
      ].join('\n');
      const output = await runLifecycleNarration(
        prompt,
        buildLifecycleContext({
          recap: session.recap,
          lifecycleKind: 'session_opening',
          openingKind
        }),
        { registry }
      );

      eventLog.append(sessionId, 'session_briefing_generated', {
        openingKind,
        text: output
      });
      eventLog.append(sessionId, 'session_opening_completed', {
        openingKind,
        text: output
      });

      return { output };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      eventLog.append(sessionId, 'session_opening_failed', {
        openingKind,
        message
      });

      throw error;
    }
  }

  async function runSessionWrapUp(): Promise<SessionInputResult> {
    const session = sessions.get(sessionId);

    if (!session) {
      throw new Error(`Missing session: ${sessionId}`);
    }

    eventLog.append(sessionId, 'session_wrap_up_started', {});

    try {
      const output = await runLifecycleNarration(
        'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.',
        buildLifecycleContext({
          recap: session.recap,
          lifecycleKind: 'session_wrap_up'
        }),
        { registry }
      );

      eventLog.append(sessionId, 'session_wrap_up_completed', {
        text: output
      });

      return { output };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      eventLog.append(sessionId, 'session_wrap_up_failed', {
        message
      });

      throw error;
    }
  }

  async function handleInput(input: string): Promise<SessionInputResult> {
    const command = parseCommand(input);

    if (command?.name === 'character') {
      const [action, ...rest] = command.args;

      if (action === 'list') {
        const charactersInCampaign = listScopedCharacterSummaries();

        return {
          output:
            charactersInCampaign.length === 0
              ? 'No characters in campaign.'
              : charactersInCampaign
                  .map((entry) => `${entry.displayName}: ${entry.summary.join(' | ')}`)
                  .join('\n')
        };
      }

      if (action === 'import') {
        const templateId = rest.join(' ').trim();

        if (!templateId) {
          return { output: 'Usage: /character import <template-id>' };
        }

        const { characterId } = commitCharacterReconciliation(
          () =>
            characterService.importLibraryCharacter({
              campaignId,
              templateId
            }),
          ({ characterId, reconciliation }) => {
            eventLog.append(sessionId, 'character_imported', { characterId, templateId });
            runtimeToolAdapter.appendCharacterStateReconciledEvent({
              characterId,
              reconciliation
            });
          }
        );

        return { output: `Character imported: ${characterId}` };
      }

      if (action === 'create') {
        const seedPrompt = rest.join(' ').trim();

        if (!seedPrompt) {
          return { output: 'Usage: /character create <prompt>' };
        }

        activeCharacterDraft = await creationService.startDraft({ seedPrompt });
        eventLog.append(sessionId, 'character_creation_started', {
          currentStepId: activeCharacterDraft.currentStepId,
          draftId: activeCharacterDraft.draftId
        });

        return {
          output: activeCharacterDraft.nextPrompt ?? 'Character draft started.'
        };
      }

      if (action === 'choose') {
        const selection = rest.join(' ').trim();

        if (!activeCharacterDraft || !activeCharacterDraft.currentStepId) {
          return { output: 'No active character draft.' };
        }

        if (!selection) {
          return { output: 'Usage: /character choose <option-id>' };
        }

        const currentStepId = activeCharacterDraft.currentStepId;

        try {
          activeCharacterDraft = await Promise.resolve(
            creationService.applyChoice({
              draft: activeCharacterDraft,
              stepId: currentStepId,
              optionId: selection
            })
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);

          if (!message.includes('does not support options')) {
            throw error;
          }

          activeCharacterDraft = creationService.applyValue({
            draft: activeCharacterDraft,
            stepId: currentStepId,
            value: selection
          });
        }

        const completedDraft = activeCharacterDraft;
        const nextPrompt = completedDraft.nextPrompt;

        if (!completedDraft.currentStepId) {
          const characterId = persistCompletedCharacterDraft(completedDraft);
          activeCharacterDraft = null;

          return {
            output: `Character draft completed: ${characterId}`
          };
        }

        return {
          output: nextPrompt ?? 'Character draft completed.'
        };
      }

      if (action === 'export') {
        const firstRuntimeCharacterId = getFirstRuntimeCharacterId();

        if (!firstRuntimeCharacterId) {
          return { output: 'No characters to export.' };
        }

        const result = characterService.exportCharacter({
          campaignId,
          characterId: firstRuntimeCharacterId
        });
        eventLog.append(sessionId, 'character_exported', {
          characterId: firstRuntimeCharacterId,
          filePath: result.filePath
        });

        return { output: `Character exported: ${result.filePath}` };
      }

      if (action === 'reload') {
        const firstRuntimeCharacterId = getFirstRuntimeCharacterId();

        if (!firstRuntimeCharacterId) {
          return { output: 'No characters to reload.' };
        }

        commitCharacterReconciliation(
          () => ({
            characterId: firstRuntimeCharacterId,
            ...characterService.reloadCharacter({
              campaignId,
              characterId: firstRuntimeCharacterId
            })
          }),
          ({ characterId, reconciliation }) => {
            eventLog.append(sessionId, 'character_reloaded', {
              characterId
            });
            runtimeToolAdapter.appendCharacterStateReconciledEvent({
              characterId,
              reconciliation
            });
          }
        );

        return {
          output: `Character reloaded: ${getCharacterDisplayName(firstRuntimeCharacterId)}`
        };
      }

      return { output: 'Usage: /character <list|import|create|choose|export|reload>' };
    }

    if (command?.name === 'rules') {
      const query = command.args.join(' ').trim();

      if (!query) {
        return { output: 'Usage: /rules <query>' };
      }

      const hit = rules.search(query, { packId: rulesPackId }).at(0);
      eventLog.append(sessionId, 'rules_lookup', { query });

      return {
        output: hit ? `Rule: ${hit.title} (${query})` : 'Rule: not found'
      };
    }

    if (command?.name === 'checkpoint') {
      const label = command.args.join(' ').trim();

      if (!label) {
        return { output: 'Usage: /checkpoint <label>' };
      }

      const checkpointId = await saveCheckpoint(label);

      return {
        output: `Checkpoint saved: ${label}`,
        checkpoint: { id: checkpointId, label }
      };
    }

    if (command?.name === 'campaign') {
      const theme = command.args.join(' ').trim();

      if (!theme) {
        return { output: 'Usage: /campaign <theme>' };
      }

      const result = await studio.generateCampaign({
        rootDir: path.join(dataDir, 'campaigns', campaignId),
        theme,
        playMode
      });

      eventLog.append(sessionId, 'campaign_drafted', {
        canonEntryId: result.canonEntryId,
        canonPromoted: result.canonPromoted,
        files: result.files,
        slug: result.slug,
        theme,
        title: result.title
      });

      return {
        output: `Campaign drafted: ${result.title}`
      };
    }

    if (command?.name === 'policy') {
      const [action, ...rest] = command.args;

      if (action === 'show') {
        const policy = policyService.showActivePolicy();
        const enginePolicy = buildGmEnginePolicy(policy);
        const policySummary = buildGmPolicySummary(policy);

        return {
          output: `Policy v${policy.version} (active):\n${JSON.stringify(
            {
              version: policy.version,
              enginePolicy,
              policySummary
            },
            null,
            2
          )}`
        };
      }

      if (action === 'diff') {
        const [fromRaw, toRaw] = rest;
        const fromVersion = Number(fromRaw);
        const toVersion = Number(toRaw);

        if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
          return {
            output:
              'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>'
          };
        }

        const diff = policyService.diffVersions(fromVersion, toVersion);

        return {
          output: `Policy diff ${fromVersion} -> ${toVersion}:\n${JSON.stringify(diff, null, 2)}`
        };
      }

      if (action === 'set') {
        const [pathExpression, ...valueParts] = rest;
        const rawValue = valueParts.join(' ').trim();

        if (!pathExpression || !rawValue) {
          return {
            output:
              'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>'
          };
        }

        const draft = policyService.setValue(pathExpression, rawValue);

        return {
          output: `Policy draft created: v${draft.version}`
        };
      }

      if (action === 'activate') {
        const version = Number(rest[0]);

        if (!Number.isInteger(version)) {
          return {
            output:
              'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>'
          };
        }

        policyService.activateVersion(version);

        return {
          output: `Policy v${version} activated for the next turn.`
        };
      }

      return {
        output:
          'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>'
      };
    }

    if (command?.name === 'audit') {
      const structuredEntries = explanations.listBySession(sessionId);
      const explainedEventIds = new Set(structuredEntries.map((entry) => entry.eventId));
      const legacyEntries = eventLog
        .listOwnerAudit(sessionId)
        .filter((entry) => !explainedEventIds.has(entry.eventId));

      return {
        output: buildAuditOutput([...structuredEntries, ...legacyEntries])
      };
    }

    if (command?.name === 'explain-turn') {
      const selector = command.args[0] ?? 'latest';
      const campaign = campaigns.get(campaignId);

      if (!campaign) {
        throw new Error(`Missing campaign: ${campaignId}`);
      }

      return {
        output: serializeTurnExplanationForSession(
          turns,
          explanations,
          sessionId,
          selector,
          campaign.activePolicyVersion
        )
      };
    }

    const session = sessions.get(sessionId);

    if (!session) {
      throw new Error(`Missing session: ${sessionId}`);
    }

    const runtimeResources = loadCurrentCampaignRuntimeResources();
    const turn = turns.start({
      sessionId,
      policyVersionId: runtimeResources.policy.version
    });
    let playerInputEventId: number | null = null;
    let gmResponseEventId: number | null = null;

    try {
      playerInputEventId = eventLog.append(sessionId, 'player_input', { text: input }, 'public', {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      });
      activeRuntimeTurnMetadata = {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      };
      const context = buildNarrationContext({
        prompt: input,
        recap: session.recap,
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      });
      const output = await runNarration(input, context, { registry });

      gmResponseEventId = eventLog.append(sessionId, 'gm_response', { text: output }, 'public', {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      });
      turns.recordGmResponseEventId({
        id: turn.id,
        gmResponseEventId
      });
      narrativeToolAdapter.finalizePendingNarrativeInfluences({
        turnId: turn.id,
        policyVersionId: turn.policyVersionId,
        outcomeEventId: gmResponseEventId
      });

      sessions.updateRecap(sessionId, appendRecap(session.recap, input, output));

      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId
      });

      return { output };
    } catch (error) {
      return failTurnSafely(
        turns,
        {
          turnId: turn.id,
          playerInputEventId,
          gmResponseEventId
        },
        error
      );
    } finally {
      if (gmResponseEventId === null) {
        narrativeToolAdapter.discardPendingNarrativeInfluences(turn.id);
      }
      activeRuntimeTurnMetadata = null;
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
}

export function createTranscriptSession(env: EnvInput = { OPENAI_API_KEY: 'test-key' }) {
  const config: AppConfig = loadConfig(env);
  const db = createDatabase(':memory:');

  runMigrations(db);

  const checkpointService = createCheckpointService(db);
  const rules = createRulesService(db);
  const eventLog = createEventLog(db);
  const sessionId = 'test-session';
  const checkpoints: Array<{ id: string; label: string }> = [];
  const system = loadSystemModule(
    pathToFileURL(
      resolveContainedPath(
        SYSTEMS_ROOT,
        DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
        DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
      )
    )
  );

  const rulesPack = createRulesPackFromModule(system);
  const rulesPackId = rulesPack.id;

  rules.indexPack(rulesPack);

  function handleInput(input: string, transcript: string[]): SessionInputResult {
    const command = parseCommand(input);

    if (command?.name === 'rules') {
      const query = command.args.join(' ').trim();

      if (!query) {
        return { output: 'Usage: /rules <query>' };
      }

      const hit = rules.search(query, { packId: rulesPackId }).at(0);
      eventLog.append(sessionId, 'rules_lookup', { query });

      return {
        output: hit ? `Rule: ${hit.title} (${query})` : 'Rule: not found'
      };
    }

    if (command?.name === 'checkpoint') {
      const label = command.args.join(' ').trim();

      if (!label) {
        return { output: 'Usage: /checkpoint <label>' };
      }

      const checkpointId = checkpointService.save(label, {
        label,
        transcript
      });
      const checkpoint = { id: checkpointId, label };

      checkpoints.push(checkpoint);
      eventLog.append(sessionId, 'checkpoint_saved', { label, checkpointId });

      return {
        output: `Checkpoint saved: ${label}`,
        checkpoint
      };
    }

    if (command?.name === 'audit') {
      return {
        output: buildAuditOutput(eventLog.listOwnerAudit(sessionId))
      };
    }

    const output = `GM> ${input}`;
    eventLog.append(sessionId, 'turn_processed', { input });

    return { output };
  }

  return {
    checkpoints,
    handleInput,
    listEvents(limit = 50) {
      return eventLog.listRecent(sessionId, limit).reverse();
    },
    model: config.model
  };
}

export function runTranscript(inputs: string[]) {
  return promiseTry(() => {
    const session = createTranscriptSession();
    const outputs: string[] = [];

    for (const [index, input] of inputs.entries()) {
      const result = session.handleInput(input, inputs.slice(0, index + 1));
      outputs.push(result.output);
    }

    return {
      outputs,
      checkpoints: session.checkpoints,
      events: session.listEvents(50),
      model: session.model
    };
  });
}
