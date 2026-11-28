import { Query } from '@nestjs/cqrs';
import type { ModuleCheckRun, ModuleTarget } from '../authoring/module-check';

/**
 * Check the modules installed under the systems root the way runtime boot loads them, then their
 * authoring examples: every installed module, or the one `target` names.
 */
export class CheckModulesQuery extends Query<ModuleCheckRun> {
  constructor(readonly target?: ModuleTarget) {
    super();
  }
}
