/** Where a character template is looked up: the system's bundled templates, then the data library. */
export type CharacterTemplateLocation = {
  /** The folder of the system's bundled templates, when it has one. */
  charactersRoot: string | undefined;
  systemModuleId: string;
  templateId: string;
};

/**
 * Character sheets as YAML files in the data directory: the character templates a campaign imports,
 * and each character's sheet in its campaign folder, which the player may edit by hand.
 */
export abstract class CharacterSheetFiles {
  /**
   * The sheet of a template: the system's bundled template when it has one with that id, else the
   * data library's. Throws when neither exists.
   */
  abstract readTemplate(location: CharacterTemplateLocation): Record<string, unknown>;
  /** Writes the character's sheet to its campaign file and returns the file's path. */
  abstract writeCampaignSheet(
    campaignId: string,
    characterId: string,
    sheet: Record<string, unknown>
  ): string;
  /** The sheet in the character's campaign file. */
  abstract readCampaignSheet(campaignId: string, characterId: string): Record<string, unknown>;
}
