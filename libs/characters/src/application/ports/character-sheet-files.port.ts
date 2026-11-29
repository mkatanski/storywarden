/** Where a character template is looked up: the system's bundled templates, then the data library. */
export type CharacterTemplateLocation = {
  /** The folder of the system's bundled templates, when it has one. */
  charactersRoot: string | undefined;
  systemModuleId: string;
  templateId: string;
};

/** Where a system's character templates are listed: its bundled templates and the data library. */
export type CharacterTemplatesLocation = Omit<CharacterTemplateLocation, 'templateId'>;

/** A character template a campaign can import: its id, where it comes from, and its sheet. */
export type CharacterTemplateFile = {
  templateId: string;
  source: 'bundled' | 'library';
  sheet: Record<string, unknown>;
};

/** A template file that cannot be read, with an error that names the file. */
export type UnreadableTemplateFile = Omit<CharacterTemplateFile, 'sheet'> & { error: string };

/** The template files of a system: those that read, and those that do not. */
export type CharacterTemplateFiles = {
  templates: CharacterTemplateFile[];
  unreadable: UnreadableTemplateFile[];
};

/**
 * Character sheets as YAML files in the data directory: the character templates a campaign imports,
 * and each character's sheet in its campaign folder, which the player may edit by hand.
 */
export abstract class CharacterSheetFiles {
  /**
   * The sheet of a template: the system's bundled template when it has one with that id, else the
   * data library's. Throws `CharacterTemplateNotFoundError` when neither exists, and an error that
   * names the file when it does not read.
   */
  abstract readTemplate(location: CharacterTemplateLocation): Record<string, unknown>;
  /**
   * Every template `readTemplate` finds, ordered by id: the system's bundled templates first, then
   * the data library's, except one that a bundled template of the same id hides. A file that does
   * not read, a YAML error or no object document, is listed apart, so it hides no other template.
   */
  abstract listTemplates(location: CharacterTemplatesLocation): CharacterTemplateFiles;
  /** Writes the character's sheet to its campaign file and returns the file's path. */
  abstract writeCampaignSheet(
    campaignId: string,
    characterId: string,
    sheet: Record<string, unknown>
  ): string;
  /** The sheet in the character's campaign file. */
  abstract readCampaignSheet(campaignId: string, characterId: string): Record<string, unknown>;
}
