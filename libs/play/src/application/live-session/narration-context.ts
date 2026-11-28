import type { QueryBus } from '@nestjs/cqrs';
import type { CharacterScope } from '@storywarden/characters';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { EventLogRepository } from '@storywarden/audit';
import { GetCombatStateQuery } from '@storywarden/combat';
import {
  type PlayMode,
  type SceneState,
  type SessionRepository,
  DEFAULT_SCENE_STATE,
  listCheckpointLabels,
  listRecentDialogue,
  toDirectoryUrl
} from '@storywarden/campaigns';
import { GetNarrativeContextQuery, type NarrativeContextPacket } from '@storywarden/narrative';
import type { RulesRepository } from '@storywarden/rules';
import type { PromptBundles } from '../ports/prompt-bundles.port';
import { DEFAULT_PROMPT_FRAGMENTS } from './defaults';
import { buildContextPacket } from './gm/context-packet';
import type { GmLifecycleContext, GmRunContext } from './gm/gm.types';
import type { CampaignRuntimeResources } from './runtime-resources';

const NARRATIVE_CONTEXT_CATEGORY_LIMIT = 3;

export type NarrationContextDeps = {
  sessionId: string;
  playMode: PlayMode;
  campaignDir: string;
  rulesPackId: string;
  sessions: SessionRepository;
  eventLog: EventLogRepository;
  rules: RulesRepository;
  /**
   * The campaign whose characters make up the party, whose narrative state frames the scene, and
   * whose pin the combat state reads.
   */
  campaign: CampaignContext;
  characterScope: CharacterScope;
  /** Answers the narrative context and combat state queries. */
  queryBus: QueryBus;
  promptBundles: PromptBundles;
  loadRuntimeResources: () => CampaignRuntimeResources;
};

export type NarrationContextInput = {
  prompt: string;
  recap: string;
  turnId: string;
  policyVersionId: number;
};

export type LifecycleContextInput = {
  recap: string;
  lifecycleKind: 'session_opening' | 'session_wrap_up';
  openingKind?: 'new_session' | 'resume';
};

function buildRulesContext(rules: RulesRepository, input: string, packId: string) {
  const directHits = rules.search({ packId, term: input }).slice(0, 5);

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
    for (const hit of rules.search({ packId, term: keyword }).slice(0, 2)) {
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

/** The narrative section of the packet: the state around the scene and the party. */
function narrativeContextOf(
  deps: NarrationContextDeps,
  scene: SceneState,
  partyCharacterIds: string[]
): Promise<NarrativeContextPacket> {
  return deps.queryBus.execute(
    new GetNarrativeContextQuery(deps.campaign, {
      sceneRefIds: {
        npcIds: scene.activeNpcIds,
        locationId: scene.locationId
      },
      partyCharacterIds,
      perCategoryLimit: NARRATIVE_CONTEXT_CATEGORY_LIMIT
    })
  );
}

/** Builds the GM context for a free-text turn, with rules hits for the player's input. */
export async function buildNarrationContext(
  deps: NarrationContextDeps,
  input: NarrationContextInput
): Promise<GmRunContext> {
  const { sessionId, sessions, eventLog, characterScope, queryBus } = deps;
  const runtimeResources = deps.loadRuntimeResources();
  const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
  const party = characterScope.listSummaries(deps.campaign);
  const cadence = await queryBus.execute(new GetCombatStateQuery({ ...deps.campaign, sessionId }));
  const narrative = await narrativeContextOf(
    deps,
    scene,
    party.map((summary) => summary.id)
  );

  return {
    sessionId,
    turnId: input.turnId,
    policyVersionId: input.policyVersionId,
    playMode: deps.playMode,
    checkpointLabels: listCheckpointLabels(eventLog, sessionId, 20),
    contextPacket: buildContextPacket({
      rules: buildRulesContext(deps.rules, input.prompt, deps.rulesPackId),
      scene,
      cadence,
      narrative,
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

/** Builds the GM context for a session opening or wrap-up, with the lifecycle prompt fragments. */
export async function buildLifecycleContext(
  deps: NarrationContextDeps,
  input: LifecycleContextInput
): Promise<GmLifecycleContext> {
  const { sessionId, sessions, eventLog, characterScope, queryBus } = deps;
  const runtimeResources = deps.loadRuntimeResources();
  const scene = sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
  const party = characterScope.listSummaries(deps.campaign);
  const cadence = await queryBus.execute(new GetCombatStateQuery({ ...deps.campaign, sessionId }));
  const narrative = await narrativeContextOf(
    deps,
    scene,
    party.map((summary) => summary.id)
  );

  return {
    sessionId,
    lifecycleKind: input.lifecycleKind,
    openingKind: input.openingKind,
    playMode: deps.playMode,
    checkpointLabels: listCheckpointLabels(eventLog, sessionId, 20),
    contextPacket: buildContextPacket({
      rules: [],
      scene,
      cadence,
      narrative,
      party,
      recap: input.recap,
      dialogue: listRecentDialogue(eventLog, sessionId, 8),
      enginePolicy: runtimeResources.enginePolicy,
      policySummary: runtimeResources.policySummary
    }),
    enginePolicy: runtimeResources.enginePolicy,
    policySummary: runtimeResources.policySummary,
    promptBundle: deps.promptBundles.resolve({
      campaignDir: toDirectoryUrl(deps.campaignDir),
      locale: runtimeResources.policy.engine.locale,
      modulePromptsRoot: toDirectoryUrl(runtimeResources.system.promptsRoot),
      defaultLocale: runtimeResources.system.defaultLocale,
      fragments: DEFAULT_PROMPT_FRAGMENTS,
      optionalFragments: ['session_opening', 'session_wrap_up']
    })
  };
}
