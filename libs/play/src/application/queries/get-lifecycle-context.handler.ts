import path from 'node:path';
import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { buildCampaignDir, toDirectoryUrl } from '@storywarden/campaigns';
import { CharacterScope } from '@storywarden/characters';
import { DatabaseOptions } from '@storywarden/core/database';
import { DEFAULT_PROMPT_FRAGMENTS } from '../live-session/defaults';
import { buildContextPacket } from '../live-session/gm/context-packet';
import type { GmLifecycleContext } from '../live-session/gm/gm.types';
import { PromptBundles } from '../ports/prompt-bundles.port';
import { readGmContextSections } from './gm-context-sections';
import { GetLifecycleContextQuery } from './get-lifecycle-context.query';

/**
 * Builds the GM context of the session's opening or wrap-up: the sections every context holds, no
 * rules, and a prompt bundle with the optional `session_opening` and `session_wrap_up` fragments.
 */
@QueryHandler(GetLifecycleContextQuery)
export class GetLifecycleContextHandler implements IQueryHandler<GetLifecycleContextQuery> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly characterScope: CharacterScope,
    private readonly eventLog: EventLogRepository,
    private readonly database: DatabaseOptions,
    private readonly promptBundles: PromptBundles
  ) {}

  async execute({ session, input }: GetLifecycleContextQuery): Promise<GmLifecycleContext> {
    const { queryBus, characterScope, eventLog } = this;
    const sections = await readGmContextSections({ queryBus, characterScope, eventLog }, session);
    const { runtimeResources } = sections;
    const { policy, system } = runtimeResources;
    const campaignDir = buildCampaignDir(path.dirname(this.database.file), session.campaignId);

    return {
      sessionId: session.sessionId,
      lifecycleKind: input.lifecycleKind,
      openingKind: input.openingKind,
      playMode: input.playMode,
      checkpointLabels: sections.checkpointLabels,
      contextPacket: buildContextPacket({
        rules: [],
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
      promptBundle: this.promptBundles.resolve({
        campaignDir: toDirectoryUrl(campaignDir),
        locale: policy.engine.locale,
        modulePromptsRoot: toDirectoryUrl(system.promptsRoot),
        defaultLocale: system.defaultLocale,
        fragments: DEFAULT_PROMPT_FRAGMENTS,
        optionalFragments: ['session_opening', 'session_wrap_up']
      })
    };
  }
}
