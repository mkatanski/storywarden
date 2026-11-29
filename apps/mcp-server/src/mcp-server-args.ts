/**
 * Where the MCP server process finds its data: the database file and the folder of the system
 * modules. It serves every campaign of the database; its tools choose which one a client plays.
 */
export type McpServerPaths = {
  dataFile: string;
  systemsRoot: string;
};
