import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { CharacterScope } from '@storywarden/characters';
import { SearchRulesQuery } from '@storywarden/rules';
import type { CampaignContext } from '@storywarden/shared/domain';
import { buildContextPacket } from '../live-session/gm/context-packet';
import type { GmRunContext } from '../live-session/gm/gm.types';
import { readGmContextSections } from './gm-context-sections';
import { GetTurnContextQuery } from './get-turn-context.query';

const RULES_HIT_LIMIT = 5;
const KEYWORD_HIT_LIMIT = 2;
const KEYWORD_MIN_LENGTH = 4;

/**
 * Builds the GM context of a turn: the sections every context holds, and the rules sections of the
 * pinned pack that match the player's input, or failing that, its longer words.
 */
@QueryHandler(GetTurnContextQuery)
export class GetTurnContextHandler implements IQueryHandler<GetTurnContextQuery> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly characterScope: CharacterScope,
    private readonly eventLog: EventLogRepository
  ) {}

  async execute({ session, input }: GetTurnContextQuery): Promise<GmRunContext> {
    const { queryBus, characterScope, eventLog } = this;
    const sections = await readGmContextSections({ queryBus, characterScope, eventLog }, session);
    const { runtimeResources } = sections;
    const rules = await this.rulesFor(
      { campaignId: session.campaignId, system: session.system },
      input.prompt
    );

    return {
      sessionId: session.sessionId,
      turnId: input.turnId,
      policyVersionId: input.policyVersionId,
      playMode: input.playMode,
      checkpointLabels: sections.checkpointLabels,
      contextPacket: buildContextPacket({
        rules,
        scene: sections.scene,
        cadence: sections.cadence,
        narrative: sections.narrative,
        party: sections.party,
        recap: input.recap,
        dialogue: sections.dialogue,
        enginePolicy: runtimeResources.enginePolicy,
        policySummary: runtimeResources.policySummary
      }),
      enginePolicy: runtimeResources.enginePolicy,
      policySummary: runtimeResources.policySummary,
      promptBundle: runtimeResources.promptBundle
    };
  }

  /**
   * The best five sections for the whole input; when it matches none, the best two for each word
   * of four letters or more, until five distinct sections are found.
   */
  private async rulesFor(campaign: CampaignContext, input: string) {
    const search = (term: string) => this.queryBus.execute(new SearchRulesQuery(campaign, term));
    const directHits = (await search(input)).slice(0, RULES_HIT_LIMIT);

    if (directHits.length > 0) {
      return directHits;
    }

    const hits = new Map<string, { title: string; text: string }>();
    const keywords = input
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((part) => part.length >= KEYWORD_MIN_LENGTH);

    for (const keyword of keywords) {
      for (const hit of (await search(keyword)).slice(0, KEYWORD_HIT_LIMIT)) {
        hits.set(`${hit.title}:${hit.text}`, { title: hit.title, text: hit.text });
      }

      if (hits.size >= RULES_HIT_LIMIT) {
        break;
      }
    }

    return Array.from(hits.values()).slice(0, RULES_HIT_LIMIT);
  }
}
