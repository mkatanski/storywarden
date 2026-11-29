import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { toErrorMessage } from '@storywarden/shared/util';

/** The data library's folder of a system's character templates. */
export function buildLibraryCharactersRoot(root: string, systemModuleId: string) {
  return path.join(
    root,
    'characters',
    'library',
    assertSafePathSegment(systemModuleId, 'systemModuleId')
  );
}

export function buildLibraryCharacterPath(
  root: string,
  systemModuleId: string,
  templateId: string
) {
  return path.join(
    buildLibraryCharactersRoot(root, systemModuleId),
    `${assertSafePathSegment(templateId, 'templateId')}.yaml`
  );
}

export function buildBundledTemplateCharacterPath(root: string, templateId: string) {
  return path.join(root, `${assertSafePathSegment(templateId, 'templateId')}.yaml`);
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

/** The object document of the YAML file; an error that names the file when it holds none. */
export function readYamlFile(filePath: string): Record<string, unknown> {
  let parsed: unknown;

  try {
    parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read YAML file ${filePath}: ${toErrorMessage(error)}`, {
      cause: error
    });
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`YAML file must contain an object document: ${filePath}`);
  }

  return parsed as Record<string, unknown>;
}

export function writeYamlFile(filePath: string, value: unknown) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, YAML.stringify(value), 'utf8');
}
