import { z } from 'zod';
import { aiConfigSchema } from '../ai/ai-config';

export const appConfigSchema = z.object({
  dataDir: z.string().min(1),
  ai: aiConfigSchema
});
