import { z } from 'zod';

export const visibilitySchema = z.enum([
  'public',
  'gm_hidden',
  'owner_audit',
  'reveal_later'
]);

export type Visibility = z.infer<typeof visibilitySchema>;

export type AuditEventEntry = {
  kind: string;
  payload: unknown;
  visibility: Visibility;
};
