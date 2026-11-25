import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  type CampaignPolicy,
  campaignPolicySchema,
  failForwardSchema,
  informationGenerositySchema
} from './types.js';
import { z } from 'zod';

const legacyCampaignPolicySchema = z
  .object({
    version: z.number().int().min(1),
    engine: z
      .object({
        locale: z.string().min(2),
        showDcs: z.boolean(),
        allowHiddenRolls: z.boolean()
      })
      .strict(),
    prompt: z
      .object({
        failForward: failForwardSchema,
        dmStyle: z.string().min(1),
        informationGenerosity: informationGenerositySchema
      })
      .strict()
  })
  .strict();

type LegacyCampaignPolicy = {
  version: number;
  engine: {
    locale: string;
    showDcs: boolean;
    allowHiddenRolls: boolean;
  };
  prompt: {
    failForward: z.infer<typeof failForwardSchema>;
    dmStyle: string;
    informationGenerosity: z.infer<typeof informationGenerositySchema>;
  };
};

function normalizeLegacyCampaignPolicy(input: LegacyCampaignPolicy): CampaignPolicy {
  return {
    schemaVersion: 1,
    version: input.version,
    engine: input.engine,
    judgment: {
      rollDisposition: 'standard' as const,
      failForward: input.prompt.failForward,
      informationGenerosity: input.prompt.informationGenerosity,
      retreatSafetyValve: 'off' as const,
      rewardCadence: 'standard' as const
    },
    tone: {
      narrationDensity: 'balanced' as const,
      npcWarmth: 'neutral' as const,
      kidSafetyLevel: 'standard' as const
    }
  };
}

export function loadCampaignPolicy(input: { campaignDir: URL; version: number }) {
  const campaignDir = fileURLToPath(input.campaignDir);
  const filePath = path.join(campaignDir, 'policy', `policy.v${input.version}.yaml`);
  const raw: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  const policy = campaignPolicySchema.safeParse(raw);

  if (policy.success) {
    if (policy.data.version !== input.version) {
      throw new Error(
        `Policy version mismatch for ${filePath}: expected ${input.version}, got ${policy.data.version}`
      );
    }

    return policy.data;
  }

  const legacyPolicy = legacyCampaignPolicySchema.safeParse(raw);

  if (!legacyPolicy.success) {
    throw policy.error;
  }

  if (legacyPolicy.data.version !== input.version) {
    throw new Error(
      `Policy version mismatch for ${filePath}: expected ${input.version}, got ${legacyPolicy.data.version}`
    );
  }

  return normalizeLegacyCampaignPolicy(legacyPolicy.data);
}
