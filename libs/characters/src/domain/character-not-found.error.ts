/** The campaign has no character with the id, or the character belongs to another pin. */
export class CharacterNotFoundError extends Error {
  override readonly name = 'CharacterNotFoundError';

  constructor(readonly characterId: string) {
    super(`Character not found: ${characterId}`);
  }
}
