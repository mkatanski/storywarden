import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import { CharacterScope } from '../../application/characters/character-scope';
import { CharacterService } from '../../application/characters/character.service';
import { TransactionRunner } from '@storywarden/core/database';
import {
  characterSummaryOutputSchema,
  nonEmptyStringInputSchema,
  Tool
} from '@storywarden/core/mcp';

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
  ok: z.literal(true)
});

/**
 * The tools for the campaign's characters: their summaries, checked through the character scope,
 * and their YAML export and reload through the character service, which records the reload's
 * reconciliation in the same transaction.
 */
@Injectable()
export class CharacterTools {
  constructor(
    private readonly characterScope: CharacterScope,
    private readonly characterService: CharacterService,
    private readonly reconciliationRecorder: CharacterReconciliationRecorder,
    private readonly transaction: TransactionRunner
  ) {}

  @Tool({
    name: 'list_characters',
    description: 'List character summaries for the active campaign.',
    input: listCharactersInput,
    output: listCharactersOutput
  })
  listCharacters(
    _input: z.output<typeof listCharactersInput>,
    session: SessionContext
  ): Promise<z.output<typeof listCharactersOutput>> {
    return promiseTry(() => ({
      characters: this.characterScope.listSummaries(session)
    }));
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
    return promiseTry(() => {
      this.characterScope.require(session, characterId);

      return this.characterService.exportCharacter(session, { characterId });
    });
  }

  @Tool({
    name: 'reload_character_yaml',
    description: 'Reload a character sheet from its exported YAML file.',
    input: reloadCharacterYamlInput,
    output: reloadCharacterYamlOutput
  })
  reloadCharacterYaml(
    { characterId }: z.output<typeof reloadCharacterYamlInput>,
    session: SessionContext
  ): Promise<z.output<typeof reloadCharacterYamlOutput>> {
    return promiseTry(() => {
      this.characterScope.require(session, characterId);
      this.transaction.run(() => {
        const { reconciliation } = this.characterService.reloadCharacter(session, {
          characterId
        });

        this.reconciliationRecorder.record(session, { characterId, reconciliation });
      });

      return { ok: true as const };
    });
  }
}
