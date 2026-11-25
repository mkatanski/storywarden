import fs from 'node:fs';
import type { LoadedSystemModule } from '../modules/types.js';
import {
  compendiumKindDefinitionSchema,
  compendiumRecordSchema,
  playBundleRecipeSchema,
  relationshipKindDefinitionSchema
} from './types.js';
import { z } from 'zod';

const rulesPackSchema = z.object({
  id: z.string(),
  system: z.string(),
  version: z.string(),
  sections: z.array(
    z
      .object({
        id: z.string(),
        title: z.string(),
        text: z.string()
      })
      .passthrough()
  ),
  compendium: z
    .object({
      definitions: z
        .object({
          kinds: z.array(compendiumKindDefinitionSchema).default([]),
          relationshipKinds: z.array(relationshipKindDefinitionSchema).default([])
        })
        .default({
          kinds: [],
          relationshipKinds: []
        }),
      records: z.array(compendiumRecordSchema).default([]),
      recipes: z.array(playBundleRecipeSchema).default([])
    })
    .optional()
    .default({
      definitions: {
        kinds: [],
        relationshipKinds: []
      },
      records: [],
      recipes: []
    })
});

export type RulesPack = z.input<typeof rulesPackSchema>;

export function createRulesPackFromModule(input: LoadedSystemModule): RulesPack {
  return {
    id: `${input.id}@${input.version}`,
    system: input.id,
    version: input.version,
    sections: input.rules,
    compendium: {
      definitions: input.compendium?.definitions ?? { kinds: [], relationshipKinds: [] },
      records: input.compendium?.records ?? [],
      recipes: input.compendium?.recipes ?? []
    }
  };
}

export function loadRulesPack(filePath: string): RulesPack {
  const pack = rulesPackSchema.parse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  const seenSectionIds = new Set<string>();

  for (const section of pack.sections) {
    if (seenSectionIds.has(section.id)) {
      throw new Error(`Duplicate rules section id: ${section.id}`);
    }

    seenSectionIds.add(section.id);
  }

  return pack;
}
