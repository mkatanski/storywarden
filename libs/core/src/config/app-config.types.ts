import { z } from 'zod';
import { aiConfigSchema } from '../ai/ai-config';

export const appConfigSchema = z.object({
  ai: aiConfigSchema.optional()
});
