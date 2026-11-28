import { Query } from '@nestjs/cqrs';
import type { LoadedSystemModule } from '../system-module.types';

/**
 * Every installed system module a campaign can be pinned to, sorted by id and then version. A
 * folder that escapes the systems root or holds a module of another pin is left out.
 */
export class ListInstalledSystemsQuery extends Query<LoadedSystemModule[]> {}
