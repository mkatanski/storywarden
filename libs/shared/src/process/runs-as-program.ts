import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Whether Node runs the module at `moduleUrl` as the program, rather than something else importing
 * it. `entry` is the path Node was started with, `process.argv[1]`. Node gives the program the URL
 * of its real path, so the entry resolves its symbolic links first: an app reached through a link,
 * as the command `npm install -g` makes or a Claude Desktop extension in a folder behind one, would
 * otherwise exit without a word.
 */
export function runsAsProgram(moduleUrl: string, entry: string | undefined): boolean {
  return entry !== undefined && moduleUrl === pathToFileURL(realpathSync(entry)).href;
}
