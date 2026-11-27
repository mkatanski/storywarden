import { describe, expect, it } from 'vitest';
import {
  createModuleDiagnostic,
  formatModuleDiagnostics
} from '#domains/game-system/diagnostics.js';

describe('module diagnostics formatting', () => {
  it('groups diagnostics by file or module scope and prints summary counts', () => {
    const output = formatModuleDiagnostics([
      {
        severity: 'error',
        code: 'module_schema_invalid',
        message: 'Character schema invalid',
        moduleId: 'example-fantasy',
        moduleVersion: '0.2.0',
        file: 'schema/character.yaml'
      },
      {
        severity: 'warning',
        code: 'module_schema_warning',
        message: 'Character schema has redundant metadata',
        moduleId: 'example-fantasy',
        moduleVersion: '0.2.0',
        file: 'schema/character.yaml'
      },
      {
        severity: 'error',
        code: 'module_rule_duplicate',
        message: 'Duplicate rule id "attack_roll"',
        moduleId: 'example-fantasy',
        moduleVersion: '0.2.0'
      }
    ]);

    expect(output).toBe(
      [
        '2 errors, 1 warning',
        '',
        'schema/character.yaml [example-fantasy@0.2.0]',
        '  ERROR module_schema_invalid: Character schema invalid',
        '  WARNING module_schema_warning: Character schema has redundant metadata',
        '',
        'example-fantasy@0.2.0',
        '  ERROR module_rule_duplicate: Duplicate rule id "attack_roll"'
      ].join('\n')
    );
  });

  it('renders structured related locations without breaking createModuleDiagnostic callers', () => {
    const diagnostic = createModuleDiagnostic({
      code: 'module_unknown_recovery',
      message: 'Unknown recovery id "short_rest"',
      moduleId: 'reference-adventure',
      moduleVersion: '0.1.0',
      file: 'schema/cadence.yaml',
      path: 'restKinds[0].completionRecoveries[0]',
      related: [
        {
          moduleId: 'reference-adventure',
          moduleVersion: '0.1.0',
          file: 'schema/resources.yaml',
          message: 'Recoveries are declared here'
        },
        {
          rootDir: '/tmp/reference-adventure/0.1.0',
          message: 'Module root inspected during validation'
        }
      ]
    });

    expect(diagnostic).toEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'module_unknown_recovery',
        related: [
          expect.objectContaining({
            file: 'schema/resources.yaml',
            message: 'Recoveries are declared here'
          }),
          expect.objectContaining({
            rootDir: '/tmp/reference-adventure/0.1.0',
            message: 'Module root inspected during validation'
          })
        ]
      })
    );

    expect(formatModuleDiagnostics([diagnostic])).toBe(
      [
        '1 error',
        '',
        'schema/cadence.yaml [reference-adventure@0.1.0]',
        '  ERROR module_unknown_recovery: Unknown recovery id "short_rest"',
        '    Path: restKinds[0].completionRecoveries[0]',
        '    Related:',
        '      - schema/resources.yaml [reference-adventure@0.1.0]: Recoveries are declared here',
        '      - /tmp/reference-adventure/0.1.0: Module root inspected during validation'
      ].join('\n')
    );
  });
});
