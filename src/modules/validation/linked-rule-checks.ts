import type { PackScopedRef } from '../../capabilities/types.js';
import type { ModuleDiagnosticsSink, ModuleScopedRelatedLocation } from '../diagnostics.js';

/**
 * The only ref kind a `linkedRules` list may hold. Links to any other kind go through
 * `relationships`.
 */
const LINKED_RULE_KIND = 'rules_section';

/** Where a `linkedRules` list is declared, so its diagnostics point at the right document. */
export type LinkedRulesScope = {
  sink: ModuleDiagnosticsSink;
  code: string;
  file: string;
  /** Path of the list inside its document, e.g. `linkedRules` or `records[0].linkedRules`. */
  path: string;
  /** How diagnostics name the rule or record that owns the list, e.g. `Rule "initiative"`. */
  owner: string;
  /** Ids of every rule declared in this module. */
  ruleIds: ReadonlySet<string>;
  /** Extra locations attached to the unknown linked rule diagnostic. */
  unknownRuleRelated?: ModuleScopedRelatedLocation[];
};

/**
 * Checks every `linkedRules` entry: its kind must be `rules_section`, and its id must name a
 * rule declared in this module.
 */
export function validateLinkedRules(scope: LinkedRulesScope, linkedRules: PackScopedRef[]) {
  const { sink, code, file, owner, ruleIds } = scope;

  linkedRules.forEach((linkedRule, linkedRuleIndex) => {
    const entryPath = `${scope.path}[${linkedRuleIndex}]`;

    if (linkedRule.kind !== LINKED_RULE_KIND) {
      sink.error({
        code,
        message: `${owner} lists "${linkedRule.kind}:${linkedRule.id}" in linkedRules, which may only hold ${LINKED_RULE_KIND} refs; link other kinds through relationships`,
        file,
        path: `${entryPath}.kind`
      });
      return;
    }

    if (ruleIds.has(linkedRule.id)) {
      return;
    }

    sink.error({
      code,
      message: `${owner} references unknown linked rule "${linkedRule.id}"`,
      file,
      path: entryPath,
      related: scope.unknownRuleRelated
    });
  });
}
