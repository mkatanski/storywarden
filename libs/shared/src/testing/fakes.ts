/**
 * A fake method that throws until a test overrides it. `path` names it in the error, for example
 * `notStubbed('effectStateService.applyEffect')`.
 */
export function notStubbed(path: string): () => never {
  return () => {
    throw new Error(`fake tool deps: ${path} not stubbed`);
  };
}
