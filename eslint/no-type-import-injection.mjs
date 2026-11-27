// Nest injects a constructor parameter by the class that `emitDecoratorMetadata` records for it.
// A class imported with `import type` is erased from the emitted code, so the metadata records
// `Object` instead, and Nest fails at bootstrap. docs/architecture/nest-nx-target.md (4.3) has the
// rules this guards. No type information is needed: the rule only matches names.

/** The name a type annotation starts with: `Clock` for `Clock`, `time` for `time.Clock`. */
function referencedName(annotation) {
  if (annotation?.type !== 'TSTypeReference') return undefined;
  let name = annotation.typeName;
  while (name.type === 'TSQualifiedName') name = name.left;
  return name.type === 'Identifier' ? name.name : undefined;
}

/** The parameter's own decorators and its type annotation, through `private x: X` and `x = y`. */
function describeParameter(parameter) {
  const inner = parameter.type === 'TSParameterProperty' ? parameter.parameter : parameter;
  const binding = inner.type === 'AssignmentPattern' ? inner.left : inner;
  return {
    decorated: (parameter.decorators?.length ?? 0) > 0 || (binding.decorators?.length ?? 0) > 0,
    name: referencedName(binding.typeAnnotation?.typeAnnotation)
  };
}

/** @type {import('eslint').Rule.RuleModule} */
export const noTypeImportInjection = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow constructor parameters of a decorated class whose type is imported with `import type`'
    },
    schema: [],
    messages: {
      typeImport:
        "'{{name}}' is imported as a type, so Nest cannot inject it by class. Import it as a value, or inject it with @Inject(token)."
    }
  },
  create(context) {
    const typeOnlyNames = new Set();
    const parameters = [];

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (node.importKind === 'type' || specifier.importKind === 'type') {
            typeOnlyNames.add(specifier.local.name);
          }
        }
      },
      'MethodDefinition[kind="constructor"]'(node) {
        const classNode = node.parent.parent;
        if ((classNode.decorators?.length ?? 0) > 0) parameters.push(...node.value.params);
      },
      // Imports may follow the class in the file, so report once every import is known.
      'Program:exit'() {
        for (const parameter of parameters) {
          const { decorated, name } = describeParameter(parameter);
          if (!decorated && name !== undefined && typeOnlyNames.has(name)) {
            context.report({ node: parameter, messageId: 'typeImport', data: { name } });
          }
        }
      }
    };
  }
};

/** The plugin that registers the rule as `local/no-type-import-injection`. */
export const localPlugin = {
  rules: { 'no-type-import-injection': noTypeImportInjection }
};
