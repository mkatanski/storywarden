import fs from 'node:fs';
import YAML from 'yaml';
import { checkProfilesDocumentSchema, type CheckProfile } from '../domain/check.types';

export function loadCheckProfiles(filePath: string): CheckProfile[] {
  const parsed: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return checkProfilesDocumentSchema.parse(parsed).profiles;
}
