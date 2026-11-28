import { AggregateRoot } from '@storywarden/shared/domain';
import type { RuntimeCharacterRecord } from './character.types';
import { CharacterCreatedEvent } from './events/character-created.event';
import { CharacterDerivedCacheRefreshedEvent } from './events/character-derived-cache-refreshed.event';
import { CharacterSheetReloadedEvent } from './events/character-sheet-reloaded.event';
import type { CharacterSheetView } from './runtime-subject-state.types';

/** Every event `Character` applies. */
export type CharacterEvent =
  CharacterCreatedEvent | CharacterSheetReloadedEvent | CharacterDerivedCacheRefreshedEvent;

/** A character as it is stored: its sheet and its derived cache, the cache always present. */
type CharacterState = RuntimeCharacterRecord & { derivedCache: Record<string, unknown> };

/** What a new player character starts from. */
export type NewCharacter = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
  /** The template it was imported from; absent for a character completed from a draft. */
  sourceLibraryId?: string;
};

/**
 * A character of a campaign, pinned to the module version it was created under: its module sheet,
 * whose version counts each sheet it was given, and its derived cache, which the sheet and the
 * advancement provider's compiled state produce. A new player character starts at sheet version 1;
 * reloading its sheet starts the next version; refreshing its derived cache keeps the version. The
 * repository saves it as it stands (`toRecord`).
 */
export class Character extends AggregateRoot<CharacterEvent> {
  private state: CharacterState;

  private constructor(state: CharacterState) {
    super(state.id);
    this.state = state;
  }

  /** A new player character at sheet version 1, completed from a draft or imported. */
  static create(input: NewCharacter): Character {
    const origin =
      input.sourceLibraryId === undefined ? {} : { sourceLibraryId: input.sourceLibraryId };
    const character = new Character({
      id: input.id,
      campaignId: input.campaignId,
      systemModuleId: input.systemModuleId,
      systemModuleVersion: input.systemModuleVersion,
      kind: 'player',
      sheetVersion: 1,
      ...origin,
      moduleSheet: input.moduleSheet,
      derivedCache: input.derivedCache
    });

    character.apply(
      new CharacterCreatedEvent(
        input.id,
        input.campaignId,
        input.sourceLibraryId === undefined ? 'created' : 'imported',
        input.sourceLibraryId
      )
    );
    return character;
  }

  /** The character as the repository stored it. */
  static restore(stored: RuntimeCharacterRecord): Character {
    return new Character({
      id: stored.id,
      campaignId: stored.campaignId,
      systemModuleId: stored.systemModuleId,
      systemModuleVersion: stored.systemModuleVersion,
      kind: stored.kind,
      sheetVersion: stored.sheetVersion,
      ...(stored.sourceLibraryId === undefined ? {} : { sourceLibraryId: stored.sourceLibraryId }),
      moduleSheet: stored.moduleSheet,
      derivedCache: stored.derivedCache ?? {}
    });
  }

  get campaignId(): string {
    return this.state.campaignId;
  }

  get sheetVersion(): number {
    return this.state.sheetVersion;
  }

  get moduleSheet(): Record<string, unknown> {
    return this.state.moduleSheet;
  }

  /** The sheet and the derived cache, as a reconciliation reads them. */
  get sheet(): CharacterSheetView {
    return { moduleSheet: this.state.moduleSheet, derivedCache: this.state.derivedCache };
  }

  /** Takes `moduleSheet` as the next sheet version, with the derived cache it produces. */
  reloadSheet(moduleSheet: Record<string, unknown>, derivedCache: Record<string, unknown>): void {
    this.apply(
      new CharacterSheetReloadedEvent(
        this.id,
        this.state.sheetVersion + 1,
        moduleSheet,
        derivedCache
      )
    );
  }

  /** Takes `derivedCache`, compiled again from the same sheet version. */
  refreshDerivedCache(derivedCache: Record<string, unknown>): void {
    this.apply(new CharacterDerivedCacheRefreshedEvent(this.id, derivedCache));
  }

  protected onCharacterSheetReloadedEvent(event: CharacterSheetReloadedEvent): void {
    this.state = {
      ...this.state,
      sheetVersion: event.sheetVersion,
      moduleSheet: event.moduleSheet,
      derivedCache: event.derivedCache
    };
  }

  protected onCharacterDerivedCacheRefreshedEvent(
    event: CharacterDerivedCacheRefreshedEvent
  ): void {
    this.state = { ...this.state, derivedCache: event.derivedCache };
  }

  /** A copy of the character as the repository stores it, and as the rules lookups read it. */
  toRecord(): CharacterState {
    return { ...this.state };
  }
}
