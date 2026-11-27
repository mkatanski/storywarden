import { z } from 'zod';

export const playModeSchema = z.enum(['solo', 'kids', 'mixed']);

export type PlayMode = z.infer<typeof playModeSchema>;
