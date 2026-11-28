import fs from 'node:fs';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { DatabaseOptions } from '@storywarden/core/database';
import {
  CharacterSheetFiles,
  type CharacterTemplateLocation
} from '../application/ports/character-sheet-files.port';
import {
  buildBundledTemplateCharacterPath,
  buildCampaignCharacterPath,
  buildLibraryCharacterPath,
  readYamlFile,
  writeYamlFile
} from './character-files';

function isReadableFile(filePath: string) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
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
