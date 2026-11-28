/** A character's derived cache was compiled again, at the same sheet version. */
export class CharacterDerivedCacheRefreshedEvent {
  constructor(
    readonly characterId: string,
    readonly derivedCache: Record<string, unknown>
  ) {}
}
