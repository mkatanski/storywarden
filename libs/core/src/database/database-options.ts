/** Where the game database lives. `DatabaseModule` provides it next to the connection. */
export class DatabaseOptions {
  constructor(
    /** The database file, or `:memory:` for one that lives only as long as its connection. */
    readonly file: string
  ) {}
}
