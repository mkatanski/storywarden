import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { ListCharacterTemplatesQuery } from '@storywarden/characters';
import {
  characterSummaryOutputSchema,
  nonEmptyStringInputSchema,
  Tool
} from '@storywarden/core/mcp';
import { campaignContextOf } from '../../application/play-contexts';
import { characterDraftSchema } from './dto/host.dto';
import type { HostConnection } from './host-connection';

const listCampaignCharactersInput = z.object({});

const listCampaignCharactersOutput = z.object({
  characters: z.array(characterSummaryOutputSchema)
});

const listCharacterTemplatesInput = z.object({});

const listCharacterTemplatesOutput = z.object({
  templates: z.array(
    z.object({
      id: z.string().min(1),
      source: z.enum(['bundled', 'library']),
      displayName: z.string().min(1),
      summary: z.array(z.string())
    })
  )
});

const importCharacterInput = z.object({
  templateId: nonEmptyStringInputSchema
});

const newCharacterOutput = z.object({
  characterId: z.string().min(1)
});

const startCharacterDraftInput = z.object({});

const characterDraftOutput = z.object({
  draft: characterDraftSchema
});

const answerCharacterDraftInput = z.object({
  answer: nonEmptyStringInputSchema
});

const answerCharacterDraftOutput = z.object({
  status: z.enum(['continued', 'completed']),
  draft: characterDraftSchema.nullable(),
  characterId: z.string().min(1).nullable()
});

/**
 * The host tools for the characters of the campaign the connection plays, before its first session
 * and during one: list them and the templates, import a template, and step through a character
 * draft. They run on the campaign's character handle, as the TUI's character commands do, so a
 * write logs its events in the open session, and in none before one is open.
 */
@Injectable()
export class HostCharacterTools {
  constructor(private readonly queryBus: QueryBus) {}

  @Tool({
    name: 'list_campaign_characters',
    description: 'List the characters of the chosen campaign, also before its first session.',
    input: listCampaignCharactersInput,
    output: listCampaignCharactersOutput,
    readOnly: true
  })
  async listCampaignCharacters(
    _input: z.output<typeof listCampaignCharactersInput>,
    connection: HostConnection
  ): Promise<z.output<typeof listCampaignCharactersOutput>> {
    return { characters: await connection.requireCampaign().characters.list() };
  }

  @Tool({
    name: 'list_character_templates',
    description: 'List the character templates the chosen campaign can import, by id.',
    input: listCharacterTemplatesInput,
    output: listCharacterTemplatesOutput,
    readOnly: true
  })
  async listCharacterTemplates(
    _input: z.output<typeof listCharacterTemplatesInput>,
    connection: HostConnection
  ): Promise<z.output<typeof listCharacterTemplatesOutput>> {
    const { campaign } = connection.requireCampaign();

    return {
      templates: await this.queryBus.execute(
        new ListCharacterTemplatesQuery(campaignContextOf(campaign))
      )
    };
  }

  @Tool({
    name: 'import_character',
    description:
      'Import a character template (see list_character_templates) as a new player character.',
    input: importCharacterInput,
    output: newCharacterOutput
  })
  async importCharacter(
    { templateId }: z.output<typeof importCharacterInput>,
    connection: HostConnection
  ): Promise<z.output<typeof newCharacterOutput>> {
    return await connection.requireCampaign().characters.importTemplate(templateId);
  }

  @Tool({
    name: 'start_character_draft',
    description:
      "Start creating a new player character step by step, from the system module's creation " +
      'steps. Answer each step with answer_character_draft.',
    input: startCharacterDraftInput,
    output: characterDraftOutput
  })
  async startCharacterDraft(
    _input: z.output<typeof startCharacterDraftInput>,
    connection: HostConnection
  ): Promise<z.output<typeof characterDraftOutput>> {
    // No draft agent reads a seed prompt in host mode: the client's model is the one talking.
    return { draft: await connection.requireCampaign().characters.startDraft('') };
  }

  @Tool({
    name: 'answer_character_draft',
    description:
      "Answer the character draft's current step: an option id, or the value itself at a step " +
      'without options. The last answer creates the character.',
    input: answerCharacterDraftInput,
    output: answerCharacterDraftOutput
  })
  async answerCharacterDraft(
    { answer }: z.output<typeof answerCharacterDraftInput>,
    connection: HostConnection
  ): Promise<z.output<typeof answerCharacterDraftOutput>> {
    const chosen = await connection.requireCampaign().characters.choose(answer);

    if (!chosen.ok) {
      throw new Error('No character draft is in progress: call start_character_draft first.');
    }

    return chosen.value.status === 'continued'
      ? { status: 'continued', draft: chosen.value.draft, characterId: null }
      : { status: 'completed', draft: null, characterId: chosen.value.characterId };
  }
}
