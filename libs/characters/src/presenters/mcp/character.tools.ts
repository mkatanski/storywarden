import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  characterSummaryOutputSchema,
  collectionReconciliationOutputSchema,
  nonEmptyStringInputSchema,
  Tool
} from '@storywarden/core/mcp';
import { ExportCharacterCommand } from '../../application/commands/export-character.command';
import { ReloadCharacterCommand } from '../../application/commands/reload-character.command';
import { ListCharactersQuery } from '../../application/queries/list-characters.query';

const listCharactersInput = z.object({});

const listCharactersOutput = z.object({
  characters: z.array(characterSummaryOutputSchema)
});

const exportCharacterYamlInput = z.object({
  characterId: nonEmptyStringInputSchema
});

const exportCharacterYamlOutput = z.object({
  filePath: z.string().min(1)
});

const reloadCharacterYamlInput = z.object({
  characterId: nonEmptyStringInputSchema
});

const reloadCharacterYamlOutput = z.object({
  ok: z.literal(true),
  ...collectionReconciliationOutputSchema.shape
});

/**
 * The tools for the campaign's characters: their summaries, a query, and their YAML export and
 * reload, commands the GM asks for, so neither announces itself in the event log; the reload logs
 * its reconciliation, and hands the GM what it changed in the owned collection.
 */
@Injectable()
export class CharacterTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'list_characters',
    description: 'List character summaries for the active campaign.',
    input: listCharactersInput,
    output: listCharactersOutput,
    readOnly: true
  })
  async listCharacters(
    _input: z.output<typeof listCharactersInput>,
    session: SessionContext
  ): Promise<z.output<typeof listCharactersOutput>> {
    return { characters: await this.queryBus.execute(new ListCharactersQuery(session, 'all')) };
  }

  @Tool({
    name: 'export_character_yaml',
    description: 'Write the current character sheet to a campaign YAML file.',
    input: exportCharacterYamlInput,
    output: exportCharacterYamlOutput
  })
  exportCharacterYaml(
    { characterId }: z.output<typeof exportCharacterYamlInput>,
    session: SessionContext
  ): Promise<z.output<typeof exportCharacterYamlOutput>> {
    return this.commandBus.execute(new ExportCharacterCommand(session, session, characterId, 'gm'));
  }

  @Tool({
    name: 'reload_character_yaml',
    description:
      "Reload a character sheet from its exported YAML file. The result names what the reload changed in the character's owned collection because the reloaded sheet no longer allows it: the items it moved back to carried and the powers it unprepared, each with the pinned module's reason.",
    input: reloadCharacterYamlInput,
    output: reloadCharacterYamlOutput
  })
  async reloadCharacterYaml(
    { characterId }: z.output<typeof reloadCharacterYamlInput>,
    session: SessionContext
  ): Promise<z.output<typeof reloadCharacterYamlOutput>> {
    const { collectionReconciliation } = await this.commandBus.execute(
      new ReloadCharacterCommand(session, session, characterId, 'gm')
    );

    return { ok: true as const, ...collectionReconciliation };
  }
}
