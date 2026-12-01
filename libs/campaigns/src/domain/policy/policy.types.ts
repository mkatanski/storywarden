import { z } from 'zod';
import { localeSchema } from '@storywarden/shared/domain';

export const policySchemaVersionSchema = z.literal(1);
export const failForwardSchema = z.enum(['off', 'soft', 'strong']);
export const rollDispositionSchema = z.enum(['conservative', 'standard', 'liberal']);
export const informationGenerositySchema = z.enum(['low', 'medium', 'high']);
export const retreatSafetyValveSchema = z.enum(['off', 'soft', 'strong']);
export const rewardCadenceSchema = z.enum(['sparse', 'standard', 'generous']);
export const narrationDensitySchema = z.enum(['terse', 'balanced', 'rich']);
export const npcWarmthSchema = z.enum(['cold', 'neutral', 'warm']);
// From the least to the most cautious: the kid safety floor (`policy-change-guard.ts`) relies on
// this order.
export const kidSafetyLevelSchema = z.enum(['standard', 'cautious', 'strict']);

export const campaignPolicySchema = z
  .object({
    schemaVersion: policySchemaVersionSchema,
    version: z.number().int().min(1),
    engine: z
      .object({
        locale: localeSchema,
        showDcs: z.boolean(),
        allowHiddenRolls: z.boolean()
      })
      .strict(),
    judgment: z
      .object({
        rollDisposition: rollDispositionSchema,
        failForward: failForwardSchema,
        informationGenerosity: informationGenerositySchema,
        retreatSafetyValve: retreatSafetyValveSchema,
        rewardCadence: rewardCadenceSchema
      })
      .strict(),
    tone: z
      .object({
        narrationDensity: narrationDensitySchema,
        npcWarmth: npcWarmthSchema,
        kidSafetyLevel: kidSafetyLevelSchema
      })
      .strict()
  })
  .strict();

export type CampaignPolicy = z.infer<typeof campaignPolicySchema>;
export type FailForwardMode = z.infer<typeof failForwardSchema>;
export type RollDisposition = z.infer<typeof rollDispositionSchema>;
export type InformationGenerosity = z.infer<typeof informationGenerositySchema>;
export type RetreatSafetyValve = z.infer<typeof retreatSafetyValveSchema>;
export type RewardCadence = z.infer<typeof rewardCadenceSchema>;
export type NarrationDensity = z.infer<typeof narrationDensitySchema>;
export type NpcWarmth = z.infer<typeof npcWarmthSchema>;
export type KidSafetyLevel = z.infer<typeof kidSafetyLevelSchema>;

export type GmPolicySummary = {
  version: number;
  rollDisposition: RollDisposition;
  failForward: FailForwardMode;
  informationGenerosity: InformationGenerosity;
  retreatSafetyValve: RetreatSafetyValve;
  rewardCadence: RewardCadence;
  narrationDensity: NarrationDensity;
  npcWarmth: NpcWarmth;
  kidSafetyLevel: KidSafetyLevel;
};

export type GmEnginePolicy = {
  locale: string;
  showDcs: boolean;
  allowHiddenRolls: boolean;
};
