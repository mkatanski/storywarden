/**
 * A player character was written at sheet version 1 in its campaign: completed from a creation
 * draft, or imported from the character template `sourceLibraryId`.
 */
export class CharacterCreatedEvent {
  constructor(
    readonly characterId: string,
    readonly campaignId: string,
    readonly origin: 'created' | 'imported',
    readonly sourceLibraryId: string | undefined
  ) {}
}
