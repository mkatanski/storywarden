/** Where the system modules live. `GameSystemsModule` provides it to the registry. */
export class GameSystemsOptions {
  constructor(
    /** The folder that holds one `<system-id>/<version>/` folder per installed module. */
    readonly systemsRoot: string
  ) {}
}
