import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import {
  CharacterTemplateNotFoundError,
  ListCharacterTemplatesQuery
} from '@storywarden/characters';
import { characterSummaryOutputSchema, nonEmptyStringInputSchema } from '@storywarden/core/mcp';
import { campaignContextOf } from '../../application/play-contexts';
import { characterDraftSchema } from './dto/host.dto';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';

const listCampaignCharactersInput = z.object({});

const listCampaignCharactersOutput = z.object({
  characters: z.array(characterSummaryOutputSchema)
});

const listCharacterTemplatesInput = z.object({});

const templateSourceSchema = z.enum(['bundled', 'library']);

const listCharacterTemplatesOutput = z.object({
  templates: z.array(
    z.object({
      id: z.string().min(1),
      source: templateSourceSchema,
      displayName: z.string().min(1),
      summary: z.array(z.string())
    })
  ),
  /** Template files that do not read, each with an error that names the file. */
  unreadable: z.array(
    z.object({ id: z.string().min(1), source: templateSourceSchema, error: z.string().min(1) })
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
 * draft. They run on the campaign's character handle, as the TUI's character commands do. A write
 * in an open session runs as an external GM's write, in the turn in progress or an implicit turn
 * (`HostConnection.writeCharacters`); before the first session it logs nothing.
 */
@Injectable()
export class HostCharacterTools {
  constructor(private readonly queryBus: QueryBus) {}

  @HostTool({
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

  @HostTool({
    name: 'list_character_templates',
    description:
      'List the character templates the chosen campaign can import, by id, and any template ' +
      'file that does not read.',
    input: listCharacterTemplatesInput,
    output: listCharacterTemplatesOutput,
    readOnly: true
  })
  async listCharacterTemplates(
    _input: z.output<typeof listCharacterTemplatesInput>,
    connection: HostConnection
  ): Promise<z.output<typeof listCharacterTemplatesOutput>> {
    const { campaign } = connection.requireCampaign();

    return this.queryBus.execute(new ListCharacterTemplatesQuery(campaignContextOf(campaign)));
  }

  @HostTool({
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
    try {
      return await connection.writeCharacters('import_character', (characters) =>
        characters.importTemplate(templateId)
      );
    } catch (error) {
      if (error instanceof CharacterTemplateNotFoundError) {
        throw new Error(`${error.message}; see list_character_templates.`, { cause: error });
      }

      throw error;
    }
  }

  @HostTool({
    name: 'start_character_draft',
    description:
      "Start creating a new player character step by step, from the system module's creation " +
      "steps. Answer each step with answer_character_draft, by one of the step's option ids.",
    input: startCharacterDraftInput,
    output: characterDraftOutput
  })
  async startCharacterDraft(
    _input: z.output<typeof startCharacterDraftInput>,
    connection: HostConnection
  ): Promise<z.output<typeof characterDraftOutput>> {
    // No draft agent reads a seed prompt in host mode: the client's model is the one talking.
    const draft = await connection.writeCharacters('start_character_draft', (characters) =>
      characters.startDraft('')
    );

    return { draft };
  }

  @HostTool({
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
    const chosen = await connection.writeCharacters('answer_character_draft', (characters) =>
      characters.choose(answer)
    );

    if (!chosen.ok) {
      throw new Error('No character draft is in progress: call start_character_draft first.');
    }

    return chosen.value.status === 'continued'
      ? { status: 'continued', draft: chosen.value.draft, characterId: null }
      : { status: 'completed', draft: null, characterId: chosen.value.characterId };
  }
}
