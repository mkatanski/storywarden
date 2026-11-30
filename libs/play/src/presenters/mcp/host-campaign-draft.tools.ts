import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { formatParseError, nonEmptyStringInputSchema } from '@storywarden/core/mcp';
import { SubmitCampaignDraftCommand } from '../../application/commands/submit-campaign-draft.command';
import { GetCampaignDraftBriefQuery } from '../../application/queries/get-campaign-draft-brief.query';
import { NoCampaignDraftError } from '../../application/studio/no-campaign-draft.error';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';

const getCampaignDraftBriefInput = z.object({
  theme: nonEmptyStringInputSchema
});

const getCampaignDraftBriefOutput = z.object({
  instructions: z.string().min(1),
  /** The JSON Schema the draft must match. */
  draftSchema: z.record(z.string(), z.unknown())
});

const submitCampaignDraftInput = z.object({
  theme: nonEmptyStringInputSchema,
  // Any object: the submission's handler checks it against the brief's schema, and its reasons
  // reach the model, which a stricter input schema would replace with the SDK's own message.
  draft: z.looseObject({})
});

const submitCampaignDraftOutput = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  files: z.array(z.string()),
  canonPromoted: z.boolean(),
  canonEntryId: z.string().optional()
});

/**
 * The host tools for a campaign draft that the client's model writes: the brief to write it from,
 * then its submission, which goes through the checks and writes the studio's own agent goes
 * through (`GetCampaignDraftBriefQuery`, `SubmitCampaignDraftCommand`). The submission records
 * `campaign_drafted` in the session, as the TUI's `/campaign draft` does, so both need an open
 * session.
 */
@Injectable()
export class HostCampaignDraftTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @HostTool({
    name: 'get_campaign_draft_brief',
    description:
      "Get the brief for a campaign seed on a theme, in the campaign's play mode: the instructions " +
      'and the JSON Schema of the draft. Write the draft, then call submit_campaign_draft with it ' +
      'and the same theme.',
    input: getCampaignDraftBriefInput,
    output: getCampaignDraftBriefOutput,
    readOnly: true
  })
  getCampaignDraftBrief(
    { theme }: z.output<typeof getCampaignDraftBriefInput>,
    connection: HostConnection
  ): Promise<z.output<typeof getCampaignDraftBriefOutput>> {
    return connection.runInSession(({ session }) =>
      this.queryBus.execute(new GetCampaignDraftBriefQuery(session, theme))
    );
  }

  @HostTool({
    name: 'submit_campaign_draft',
    description:
      'Submit a campaign draft written from get_campaign_draft_brief, with its theme: it is checked ' +
      "against the brief's schema, written to the campaign's folder and added to its canon. A " +
      'draft that does not match fails with the reasons.',
    input: submitCampaignDraftInput,
    output: submitCampaignDraftOutput
  })
  async submitCampaignDraft(
    { theme, draft }: z.output<typeof submitCampaignDraftInput>,
    connection: HostConnection
  ): Promise<z.output<typeof submitCampaignDraftOutput>> {
    try {
      return await connection.runInSession(({ session }) =>
        this.commandBus.execute(new SubmitCampaignDraftCommand(session, theme, draft))
      );
    } catch (error) {
      // The owner reads the one no-draft message; the model needs the reasons to correct its draft.
      if (error instanceof NoCampaignDraftError) {
        throw new Error(
          `The draft does not match the brief's draftSchema:\n${formatParseError(error.cause)}\n` +
            'Correct it and submit it again.',
          { cause: error }
        );
      }

      throw error;
    }
  }
}
