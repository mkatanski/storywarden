// Public API of @storywarden/shared/process: what an app's entry reads of the Node process it runs
// as. It reads the filesystem, so it is apart from /util, which a domain may import.
export { runsAsProgram } from './runs-as-program';
