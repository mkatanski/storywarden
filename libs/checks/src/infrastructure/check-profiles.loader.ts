import fs from 'node:fs';
import YAML from 'yaml';
import { resolutionProfilesDocumentSchema, type ResolutionProfile } from '../domain/check.types';

export function loadResolutionProfiles(filePath: string): ResolutionProfile[] {
  const parsed: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return resolutionProfilesDocumentSchema.parse(parsed).profiles;
}
