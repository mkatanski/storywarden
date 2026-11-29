import fs from 'node:fs';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { DatabaseOptions } from '@storywarden/core/database';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import {
  CharacterSheetFiles,
  type CharacterTemplateFile,
  type CharacterTemplateLocation,
  type CharacterTemplatesLocation
} from '../application/ports/character-sheet-files.port';
import {
  buildBundledTemplateCharacterPath,
  buildCampaignCharacterPath,
  buildLibraryCharacterPath,
  buildLibraryCharactersRoot,
  readYamlFile,
  writeYamlFile
} from './character-files';

const TEMPLATE_EXTENSION = '.yaml';

function isReadableFile(filePath: string) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Whether `templateId` can name a template file, which `readTemplate` checks as well. */
function isTemplateId(templateId: string) {
  try {
    assertSafePathSegment(templateId, 'templateId');
    return true;
  } catch {
    return false;
  }
}

/**
 * The templates in `folder`, ordered by id: its readable `.yaml` files whose name is an id a
 * template can be imported by. A missing folder has none.
 */
function readTemplatesIn(
  folder: string,
  source: CharacterTemplateFile['source']
): CharacterTemplateFile[] {
  if (!fs.existsSync(folder)) {
    return [];
  }

  return fs
    .readdirSync(folder)
    .filter((name) => name.endsWith(TEMPLATE_EXTENSION))
    .map((name) => name.slice(0, -TEMPLATE_EXTENSION.length))
    .filter(
      (templateId) =>
        isTemplateId(templateId) &&
        isReadableFile(path.join(folder, `${templateId}${TEMPLATE_EXTENSION}`))
    )
    .sort()
    .map((templateId) => ({
      templateId,
      source,
      sheet: readYamlFile(path.join(folder, `${templateId}${TEMPLATE_EXTENSION}`))
    }));
}

/**
 * The character YAML files in the data directory, the folder of the database file: the template
 * library in `characters/library/<system>/` and each campaign's sheets in
 * `campaigns/<campaign>/characters/`. Bundled templates come from the system module's folder.
 */
@Injectable()
export class FileSystemCharacterSheetFiles extends CharacterSheetFiles {
  private readonly dataDir: string;

  constructor(database: DatabaseOptions) {
    super();
    this.dataDir = path.dirname(database.file);
  }

  override readTemplate(location: CharacterTemplateLocation): Record<string, unknown> {
    return readYamlFile(this.resolveTemplatePath(location));
  }

  override listTemplates({
    charactersRoot,
    systemModuleId
  }: CharacterTemplatesLocation): CharacterTemplateFile[] {
    const bundled = charactersRoot ? readTemplatesIn(charactersRoot, 'bundled') : [];
    const library = readTemplatesIn(
      buildLibraryCharactersRoot(this.dataDir, systemModuleId),
      'library'
    ).filter(({ templateId }) => !bundled.some((template) => template.templateId === templateId));

    return [...bundled, ...library];
  }

  override writeCampaignSheet(
    campaignId: string,
    characterId: string,
    sheet: Record<string, unknown>
  ): string {
    const filePath = buildCampaignCharacterPath(this.dataDir, campaignId, characterId);

    writeYamlFile(filePath, sheet);
    return filePath;
  }

  override readCampaignSheet(campaignId: string, characterId: string): Record<string, unknown> {
    return readYamlFile(buildCampaignCharacterPath(this.dataDir, campaignId, characterId));
  }

  private resolveTemplatePath({
    charactersRoot,
    systemModuleId,
    templateId
  }: CharacterTemplateLocation) {
    const bundledTemplatePath = charactersRoot
      ? buildBundledTemplateCharacterPath(charactersRoot, templateId)
      : null;

    if (bundledTemplatePath && isReadableFile(bundledTemplatePath)) {
      return bundledTemplatePath;
    }

    const libraryTemplatePath = buildLibraryCharacterPath(this.dataDir, systemModuleId, templateId);

    if (isReadableFile(libraryTemplatePath)) {
      return libraryTemplatePath;
    }

    throw new Error(
      `Character template not found: ${templateId} (checked system templates and data library)`
    );
  }
}
