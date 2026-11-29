/** What the MCP server process needs to serve the tools of one session. */
export type McpServerProcessOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
};

/**
 * The arguments the process was started with: the one session it serves, the database file and the
 * folder of the system modules. The root module provides them, so the server builds the session's
 * value from them.
 */
export class McpServerArgs implements McpServerProcessOptions {
  readonly campaignId: string;
  readonly dataFile: string;
  readonly systemsRoot: string;
  readonly systemId: string;
  readonly systemVersion: string;
  readonly sessionId: string;

  constructor(args: McpServerProcessOptions) {
    this.campaignId = args.campaignId;
    this.dataFile = args.dataFile;
    this.systemsRoot = args.systemsRoot;
    this.systemId = args.systemId;
    this.systemVersion = args.systemVersion;
    this.sessionId = args.sessionId;
  }
}
