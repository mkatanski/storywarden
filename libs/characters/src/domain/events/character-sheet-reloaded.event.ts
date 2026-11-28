/**
 * A character's sheet was read back from its campaign file as sheet version `sheetVersion`, with
 * the derived cache it produces.
 */
export class CharacterSheetReloadedEvent {
  constructor(
    readonly characterId: string,
    readonly sheetVersion: number,
    readonly moduleSheet: Record<string, unknown>,
    readonly derivedCache: Record<string, unknown>
  ) {}
}
