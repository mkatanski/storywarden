/**
 * Where the system modules live. `GameSystemsModule` provides it and exports it: the registry loads
 * the modules under it, module-check checks them there, and a live session hands it to the MCP
 * server process it launches.
 */
export class GameSystemsOptions {
  constructor(
    /** The folder that holds one `<system-id>/<version>/` folder per installed module. */
    readonly systemsRoot: string
  ) {}
}
