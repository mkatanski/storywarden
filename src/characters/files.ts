import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { assertSafePathSegment } from '../filesystem/path-segment.js';

export function buildLibraryCharacterPath(
  root: string,
  systemModuleId: string,
  templateId: string
) {
  return path.join(
    root,
    'characters',
    'library',
    assertSafePathSegment(systemModuleId, 'systemModuleId'),
    `${assertSafePathSegment(templateId, 'templateId')}.yaml`
  );
}

export function buildBundledTemplateCharacterPath(root: string, templateId: string) {
  return path.join(
    root,
    `${assertSafePathSegment(templateId, 'templateId')}.yaml`
  );
}

export function buildCampaignCharacterPath(root: string, campaignId: string, characterId: string) {
  return path.join(
    root,
    'campaigns',
    assertSafePathSegment(campaignId, 'campaignId'),
    'characters',
    `${assertSafePathSegment(characterId, 'characterId')}.yaml`
  );
}

export function readYamlFile(filePath: string): Record<string, unknown> {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`YAML file must contain an object document: ${filePath}`);
  }

  return parsed as Record<string, unknown>;
}

export function writeYamlFile(filePath: string, value: unknown) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${YAML.stringify(value)}`, 'utf8');
}
