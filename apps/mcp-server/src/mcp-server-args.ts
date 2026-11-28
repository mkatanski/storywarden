import type { McpServerProcessOptions } from '@storywarden/play';

/**
 * The arguments the process was started with: the one session it serves, the database file, the
 * folder of the system modules and, while a GM turn can run, the turn context file. The root module
 * provides them, so the server builds each call's session from them.
 */
export class McpServerArgs implements McpServerProcessOptions {
  readonly campaignId: string;
  readonly dataFile: string;
  readonly systemsRoot: string;
  readonly systemId: string;
  readonly systemVersion: string;
  readonly sessionId: string;
  readonly turnContextFile?: string;

  constructor(args: McpServerProcessOptions) {
    this.campaignId = args.campaignId;
    this.dataFile = args.dataFile;
    this.systemsRoot = args.systemsRoot;
    this.systemId = args.systemId;
    this.systemVersion = args.systemVersion;
    this.sessionId = args.sessionId;
    this.turnContextFile = args.turnContextFile;
  }
}
