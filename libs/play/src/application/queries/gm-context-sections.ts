import type { QueryBus } from '@nestjs/cqrs';
import type { EventLogRepository } from '@storywarden/audit';
import {
  GetSceneStateQuery,
  listCheckpointLabels,
  listRecentDialogue,
  type PlayMode,
  type SceneState
} from '@storywarden/campaigns';
import { ListCharactersQuery, type CharacterSummary } from '@storywarden/characters';
import { GetCombatStateQuery, type CombatSnapshotReadModel } from '@storywarden/combat';
import { GetNarrativeContextQuery, type NarrativeContextPacket } from '@storywarden/narrative';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { requireCampaign } from '../campaign-record';
import {
  GetRuntimeResourcesQuery,
  type CampaignRuntimeResources
} from './get-runtime-resources.query';

const NARRATIVE_CONTEXT_CATEGORY_LIMIT = 3;
const CHECKPOINT_LABEL_EVENT_LIMIT = 20;
const DIALOGUE_EVENT_LIMIT = 8;

/** What the GM context queries read the session's sections through. */
export type GmContextSectionsDeps = {
  queryBus: QueryBus;
  eventLog: EventLogRepository;
};

/** The sections every GM context holds, for a turn as for the session's opening or wrap-up. */
export type GmContextSections = {
  runtimeResources: CampaignRuntimeResources;
  /** The campaign's play mode, which the GM plays in. */
  playMode: PlayMode;
  scene: SceneState;
  /** The campaign's characters, which make up the party. */
  party: CharacterSummary[];
  cadence: CombatSnapshotReadModel;
  /** The narrative state around the scene and the party. */
  narrative: NarrativeContextPacket;
  checkpointLabels: string[];
  dialogue: string[];
};

/**
 * The player's inputs and the GM's responses among the session's latest events, oldest first, as
 * every GM context and the session brief show them.
 */
export function readRecentDialogue(eventLog: EventLogRepository, sessionId: string): string[] {
  return listRecentDialogue(eventLog, sessionId, DIALOGUE_EVENT_LIMIT);
}

/**
 * Reads the sections of a GM context for `session`: the campaign's runtime resources first, so a
 * module or policy file that fails to load fails the context, then its play mode, the scene, the
 * party, the combat state and the narrative state around them, then the checkpoint labels and the
 * recent dialogue from the event log.
 */
export async function readGmContextSections(
  { queryBus, eventLog }: GmContextSectionsDeps,
  session: SessionContext
): Promise<GmContextSections> {
  const { sessionId } = session;
  // The campaign's own context, without the session's turn.
  const campaign: CampaignContext = { campaignId: session.campaignId, system: session.system };
  const runtimeResources = await queryBus.execute(new GetRuntimeResourcesQuery(campaign));
  const { playMode } = await requireCampaign(queryBus, campaign.campaignId);
  const scene = await queryBus.execute(new GetSceneStateQuery(session));
  const party = await queryBus.execute(new ListCharactersQuery(campaign, 'all'));
  const cadence = await queryBus.execute(new GetCombatStateQuery({ ...campaign, sessionId }));
  const narrative = await queryBus.execute(
    new GetNarrativeContextQuery(campaign, {
      sceneRefIds: { npcIds: scene.activeNpcIds, locationId: scene.locationId },
      partyCharacterIds: party.map((summary) => summary.id),
      perCategoryLimit: NARRATIVE_CONTEXT_CATEGORY_LIMIT
    })
  );

  return {
    runtimeResources,
    playMode,
    scene,
    party,
    cadence,
    narrative,
    checkpointLabels: listCheckpointLabels(eventLog, sessionId, CHECKPOINT_LABEL_EVENT_LIMIT),
    dialogue: readRecentDialogue(eventLog, sessionId)
  };
}
