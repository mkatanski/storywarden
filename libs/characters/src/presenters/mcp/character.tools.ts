import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import type { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import type { CharacterScope } from '../../application/characters/character-scope';
import type { CharacterService } from '../../application/characters/character.service';
import type { TransactionRunner } from '@storywarden/core/database';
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
 * What the character tools use: the campaign, its character scope, which lists the summaries and
 * checks each character a tool names, the character service that writes and reads the YAML files,
 * and the session's reconciliation recorder, inside one transaction with the reload.
 */
export type CharacterToolsDeps = {
  campaignId: string;
  characterScope: Pick<CharacterScope, 'listSummaries' | 'require'>;
  characterService: Pick<CharacterService, 'exportCharacter' | 'reloadCharacter'>;
  reconciliationRecorder: Pick<CharacterReconciliationRecorder, 'record'>;
  transaction: TransactionRunner;
};

/** The tools for the campaign's characters: their summaries and their YAML export and reload. */
export class CharacterTools {
  constructor(private readonly deps: CharacterToolsDeps) {}

  @Tool({
    name: 'list_characters',
    description: 'List character summaries for the active campaign.',
    input: listCharactersInput,
    output: listCharactersOutput
  })
  listCharacters(): Promise<z.output<typeof listCharactersOutput>> {
    return promiseTry(() => ({ characters: this.deps.characterScope.listSummaries() }));
  }

  @Tool({
    name: 'export_character_yaml',
    description: 'Write the current character sheet to a campaign YAML file.',
    input: exportCharacterYamlInput,
    output: exportCharacterYamlOutput
  })
  exportCharacterYaml({
    characterId
  }: z.output<typeof exportCharacterYamlInput>): Promise<
    z.output<typeof exportCharacterYamlOutput>
  > {
    return promiseTry(() => {
      this.deps.characterScope.require(characterId);

      return this.deps.characterService.exportCharacter({
        campaignId: this.deps.campaignId,
        characterId
      });
    });
  }

  @Tool({
    name: 'reload_character_yaml',
    description: 'Reload a character sheet from its exported YAML file.',
    input: reloadCharacterYamlInput,
    output: reloadCharacterYamlOutput
  })
  reloadCharacterYaml({
    characterId
  }: z.output<typeof reloadCharacterYamlInput>): Promise<
    z.output<typeof reloadCharacterYamlOutput>
  > {
    return promiseTry(() => {
      this.deps.characterScope.require(characterId);
      this.deps.transaction.run(() => {
        const { reconciliation } = this.deps.characterService.reloadCharacter({
          campaignId: this.deps.campaignId,
          characterId
        });

        this.deps.reconciliationRecorder.record({ characterId, reconciliation });
      });

      return { ok: true as const };
    });
  }
}
