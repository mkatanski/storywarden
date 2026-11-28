import type { ModuleExample } from './schemas';
import type { ModuleDiagnosticIdentity } from '../../../domain/module-diagnostics';

export type ModuleExampleRunResult = {
  id: string;
  kind: ModuleExample['kind'];
  ok: boolean;
  expected: ModuleExample['expect'];
  actual: Record<string, unknown>;
};

export type ModuleExampleEntry =
  | {
      fileName: string;
      ok: true;
      value: ModuleExample;
    }
  | {
      fileName: string;
      ok: false;
      kind: 'schema' | 'yaml';
      errorMessage: string;
    };

export type ExampleIdentity = ModuleDiagnosticIdentity;

export type ExampleKnownIds = {
  ruleIds?: Set<string>;
  resourceIds?: Set<string>;
  effectIds?: Set<string>;
  recoveryIds?: Set<string>;
  profileIds?: Set<string>;
  counterIds?: Set<string>;
  travelPaceIds?: Set<string>;
  restKindIds?: Set<string>;
  actionSlotIds?: Set<string>;
};

export type ExampleKind = ModuleExample['kind'];

/** The example variant for one kind, so per-kind handlers get a narrowed example. */
export type ExampleOfKind<K extends ExampleKind> = Extract<ModuleExample, { kind: K }>;
