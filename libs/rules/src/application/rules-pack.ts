import fs from 'node:fs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { RulesSystem, RulesSystemSource } from './ports/rules-system-source.port';
import {
  compendiumKindDefinitionSchema,
  compendiumRecordSchema,
  linkedRuleRefSchema,
  playBundleRecipeSchema,
  relationshipKindDefinitionSchema
} from '../domain/rules.types';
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
 * Checks a rules pack against the pack schema. The rules repository runs this before it indexes a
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

/** The id of the rules pack built from a system module: `<id>@<version>`. */
export function rulesPackIdOf(system: Pick<RulesSystem, 'id' | 'version'>): string {
  return `${system.id}@${system.version}`;
}

/**
 * The id of the rules pack of the module `campaign` is pinned to: the one pack the campaign's
 * rules and compendium lookups read.
 */
export function pinnedRulesPackId(systems: RulesSystemSource, campaign: CampaignContext): string {
  return rulesPackIdOf(systems.get(campaign.system));
}

export function createRulesPackFromModule(input: RulesSystem): RulesPack {
  return {
    id: rulesPackIdOf(input),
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
