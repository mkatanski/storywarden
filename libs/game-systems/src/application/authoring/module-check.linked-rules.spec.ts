import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { parseDocument } from 'yaml';
import { expect } from '@storywarden/shared/testing';
import { checkSystemModuleRoot } from './module-check';
import { builtInModuleCheck } from '../../testing/providers';

type LinkedRuleRef = {
  kind: string;
  id: string;
};

/** A document that declares a `linkedRules` list, and how module-check reports on it. */
type LinkedRulesOwner = {
  label: string;
  code: string;
  file: string;
  /** Where the list sits inside the YAML document. */
  documentPath: Array<string | number>;
  /** Where diagnostics point for the list. */
  diagnosticPath: string;
  /** How diagnostics name the owning rule or record. */
  name: string;
};

const owners: LinkedRulesOwner[] = [
  {
    label: 'rule',
    code: 'module_rule_invalid',
    file: 'rules/ability_checks.yaml',
    documentPath: ['linkedRules'],
    diagnosticPath: 'linkedRules',
    name: 'Rule "ability_checks"'
  },
  {
    label: 'compendium record',
    code: 'module_compendium_invalid',
    file: 'compendium/records.yaml',
    documentPath: ['records', 0, 'linkedRules'],
    diagnosticPath: 'records[0].linkedRules',
    name: 'Record "class:fighter"'
  }
];

/** Copies the smoke pack, replaces one `linkedRules` list, and runs module-check on the copy. */
function checkWithLinkedRules(owner: LinkedRulesOwner, linkedRules: LinkedRuleRef[]) {
  const sourceRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-linked-rules-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const filePath = path.join(rootDir, owner.file);
  const document = parseDocument(readFileSync(filePath, 'utf8'));

  document.setIn(owner.documentPath, document.createNode(linkedRules));
  writeFileSync(filePath, document.toString(), 'utf8');

  return checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck).diagnostics;
}

describe.each(owners)('linkedRules on a $label', (owner) => {
  it('rejects an entry whose kind is not rules_section', () => {
    const diagnostics = checkWithLinkedRules(owner, [
      { kind: 'rules_section', id: 'initiative' },
      { kind: 'feature', id: 'power_strike' }
    ]);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: owner.code,
        file: owner.file,
        path: `${owner.diagnosticPath}[1].kind`,
        message: `${owner.name} lists "feature:power_strike" in linkedRules, which may only hold rules_section refs; link other kinds through relationships`
      })
    ]);
  });

  it('rejects a rules_section entry that names no rule in the module', () => {
    const diagnostics = checkWithLinkedRules(owner, [
      { kind: 'rules_section', id: 'initiative' },
      { kind: 'rules_section', id: 'missing_rule' }
    ]);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: owner.code,
        file: owner.file,
        path: `${owner.diagnosticPath}[1]`,
        message: `${owner.name} references unknown linked rule "missing_rule"`
      })
    ]);
  });

  it('accepts a rules_section entry that names a rule in the module', () => {
    const diagnostics = checkWithLinkedRules(owner, [{ kind: 'rules_section', id: 'initiative' }]);

    expect(diagnostics).toEqual([]);
  });
});
