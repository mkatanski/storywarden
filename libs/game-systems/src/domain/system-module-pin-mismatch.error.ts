/** A module folder `<id>/<version>/` holds a module whose manifest names another id or version. */
export class SystemModulePinMismatchError extends Error {
  override name = 'SystemModulePinMismatchError';
}
