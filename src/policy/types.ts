import { z } from 'zod';

export const failForwardSchema = z.enum(['off', 'soft', 'strong']);

export const campaignPolicySchema = z
  .object({
    version: z.number().int().min(1),
    engine: z
      .object({
        showDcs: z.boolean(),
        allowHiddenRolls: z.boolean(),
        locale: z.string().min(2)
      })
      .strict(),
    prompt: z
      .object({
        failForward: failForwardSchema,
        dmStyle: z.string().min(1),
        informationGenerosity: z.enum(['low', 'medium', 'high'])
      })
      .strict()
  })
  .strict();

export type CampaignPolicy = z.infer<typeof campaignPolicySchema>;
export type FailForwardMode = z.infer<typeof failForwardSchema>;
