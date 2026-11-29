/** Neither the system module's bundled templates nor the data library has a template of the id. */
export class CharacterTemplateNotFoundError extends Error {
  override readonly name = 'CharacterTemplateNotFoundError';

  constructor(readonly templateId: string) {
    super(
      `Character template not found: ${templateId} (checked system templates and data library)`
    );
  }
}
