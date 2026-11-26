import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildTurnExplanationDossier, serializeTurnExplanation } from '../audit/explain-turn.js';
import { collectOwnerAuditEntries, serializeOwnerAudit } from '../audit/turn-audit.js';
import type { AuditEventEntry, OwnerAuditEntry } from '../audit/types.js';
import { loadConfig } from '../config/env.js';
import { createLocalStudio } from './studio.js';
import type { AppConfig, PlayMode } from '../core/types.js';
import { assertAdvancementDerivedStateLookupConfigured } from '../advancement-derived-state/service.js';
import { createToolRegistry, type ToolRegistry } from '../tools/registry.js';
import {
  discardPendingNarrativeInfluences,
  drainPendingNarrativeInfluencesForSession,
  finalizePendingNarrativeInfluences
} from '../tools/support/narrative-influence.js';
import { appendCharacterStateReconciledEvent } from '../tools/support/runtime-events.js';
import { assertSafePathSegment } from '../filesystem/path-segment.js';
import { createCodexGmRuntime } from '../gm/codex-gm.js';
import type { GmLifecycleContext, GmRunContext, GmRuntime } from '../gm/types.js';
import { buildContextPacket } from '../memory/context-packet.js';
import { buildDefaultCampaignPolicyFileContents } from '../policy/default-policy.js';
import { loadCampaignPolicy } from '../policy/policy-loader.js';
import { buildGmEnginePolicy, buildGmPolicySummary } from '../policy/policy-summary.js';
import { createPolicyService } from '../policy/policy-service.js';
import { resolvePromptBundle } from '../prompts/prompt-resolver.js';
import { createRulesPackFromModule } from '../rules/rules-pack.js';
import { loadPinnedSystemModule } from '../modules/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '../modules/module-root.js';
import {
  createCampaignRuntime,
  createSessionRuntime,
  openStorage,
  runSessionStartup,
  type OwnedRuntimeCollectionsLookup,
  type Storage
} from '../runtime/index.js';
import {
  appendRecap,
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
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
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
const DEFAULT_PROMPT_FRAGMENTS = ['gm_contract', 'gm_narration', 'rules_rulings'];
const DEFAULT_SESSION_TITLE = 'Current Session';
const NARRATIVE_CONTEXT_CATEGORY_LIMIT = 3;

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

function buildRulesContext(rules: Storage['rules'], input: string, packId: string) {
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
  turns: Storage['repos']['turns'],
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
  turns: Storage['repos']['turns'],
  explanations: Storage['repos']['explanations'],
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
  const system = loadPinnedSystemModule(
    DEFAULT_SYSTEMS_ROOT,
    input.campaign.systemModuleId,
    input.campaign.systemModuleVersion
  );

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
  const storage = openStorage(dataFile);
  const { eventLog, rules, transaction } = storage;
  const { campaigns, sessions, turns, explanations, policyVersions } = storage.repos;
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
  const campaignRuntime = createCampaignRuntime(storage, {
    campaign: activeCampaign,
    system: initialResources.system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup,
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });
  const { characterScope, characterService, creationService, narrativeContextService } =
    campaignRuntime;
  const rulesPackId = campaignRuntime.rulesPack.id;
  const policyService = createPolicyService({
    campaignDir,
    campaignId,
    sessionId,
    campaigns,
    policyVersions,
    eventLog
  });
  let activeRuntimeTurnMetadata: { turnId: string; policyVersionId: number } | null = null;
  let activeCharacterDraft: Awaited<ReturnType<typeof creationService.startDraft>> | null = null;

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

  const sessionRuntime = createSessionRuntime(campaignRuntime, {
    sessionId,
    getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined,
    turnContextAvailable: true
  });
  const { toolContext, saveCheckpoint, cadenceService } = sessionRuntime;

  drainPendingNarrativeInfluencesForSession(toolContext, sessionId);
  runSessionStartup(sessionRuntime);

  function getFirstRuntimeCharacterId() {
    return characterScope.list()[0]?.id ?? null;
  }

  function getCharacterDisplayName(characterId: string) {
    return (
      characterScope.listSummaries().find((summary) => summary.id === characterId)?.displayName ??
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
        appendCharacterStateReconciledEvent(toolContext, {
          characterId,
          reconciliation
        });
      }
    );

    return characterId;
  }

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

  const registry = createToolRegistry(toolContext);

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
    const party = characterScope.listSummaries();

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
    const party = characterScope.listSummaries();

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
        const charactersInCampaign = characterScope.listSummaries();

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
            appendCharacterStateReconciledEvent(toolContext, {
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
            appendCharacterStateReconciledEvent(toolContext, {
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
      finalizePendingNarrativeInfluences(toolContext, {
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
        discardPendingNarrativeInfluences(toolContext, turn.id);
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
  const { rules, eventLog, checkpoints: checkpointService } = openStorage(':memory:');
  const sessionId = 'test-session';
  const checkpoints: Array<{ id: string; label: string }> = [];
  const system = loadPinnedSystemModule(
    DEFAULT_SYSTEMS_ROOT,
    DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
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
