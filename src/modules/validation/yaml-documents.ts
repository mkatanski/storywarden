import fs from 'node:fs';
import YAML from 'yaml';

export function parseYamlDocument(pathname: string): unknown {
  return YAML.parse(fs.readFileSync(pathname, 'utf8'));
}

export function parseYamlDocuments(pathname: string): unknown[] {
  return YAML.parseAllDocuments(fs.readFileSync(pathname, 'utf8')).map((document) => {
    const value: unknown = document.toJS();
    return value;
  });
}
