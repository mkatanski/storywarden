import fs from 'node:fs';
import type { ModuleRule } from '../modules/types.js';
import { z } from 'zod';

const rulesPackSchema = z.object({
  id: z.string(),
  system: z.string(),
  version: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      text: z.string()
    })
  )
});

export type RulesPack = z.infer<typeof rulesPackSchema>;

export function createRulesPackFromModule(input: {
  id: string;
  version: string;
  rules: ModuleRule[];
}): RulesPack {
  return {
    id: `${input.id}@${input.version}`,
    system: input.id,
    version: input.version,
    sections: input.rules.map((rule) => ({
      id: rule.id,
      title: rule.title,
      text: rule.text
    }))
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
