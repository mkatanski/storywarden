import fs from 'node:fs';
import {
  type compendiumDefinitionsDocumentSchema,
  compendiumKindDefinitionSchema,
  compendiumRecordSchema,
  linkedRuleRefSchema,
  playBundleRecipeSchema,
  relationshipKindDefinitionSchema,
  type rulesSectionSchema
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
        text: z.string(),
        linkedRules: z.array(linkedRuleRefSchema).default([])
      })
      .loose()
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

/** A rules pack as a caller builds it: from a loaded module, a JSON file, or code. */
export type RulesPack = z.input<typeof rulesPackSchema>;

/** A rules pack checked by `parseRulesPack`, with every default filled in. */
export type ParsedRulesPack = z.output<typeof rulesPackSchema>;

/**
 * Checks a rules pack against the pack schema. The rules service runs this before it indexes a
 * pack, so a pack built in code, which never went through module validation, still cannot store
 * a `linkedRules` entry that is not a rules_section ref.
 */
export function parseRulesPack(input: unknown): ParsedRulesPack {
  const result = rulesPackSchema.safeParse(input);

  if (!result.success) {
    throw new Error(`Invalid rules pack: ${z.prettifyError(result.error)}`, {
      cause: result.error
    });
  }

  return result.data;
}

/**
 * The parts of a loaded system module that `createRulesPackFromModule` reads. A loaded module is
 * assignable to it, so the rules domain does not depend on the module loader's types.
 */
export type RulesPackSource = {
  id: string;
  version: string;
  rules: z.infer<typeof rulesSectionSchema>[];
  compendium?: {
    definitions: z.infer<typeof compendiumDefinitionsDocumentSchema>;
    records: z.infer<typeof compendiumRecordSchema>[];
    recipes: z.infer<typeof playBundleRecipeSchema>[];
  };
};

export function createRulesPackFromModule(input: RulesPackSource): RulesPack {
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

export function loadRulesPack(filePath: string): ParsedRulesPack {
  const pack = parseRulesPack(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  const seenSectionIds = new Set<string>();

  for (const section of pack.sections) {
    if (seenSectionIds.has(section.id)) {
      throw new Error(`Duplicate rules section id: ${section.id}`);
    }

    seenSectionIds.add(section.id);
  }

  return pack;
}
