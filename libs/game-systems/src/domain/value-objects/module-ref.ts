import { ValueObject, type SystemModulePin } from '@storywarden/shared/domain';

/**
 * A system module named by its id and exact version: one `<id>/<version>/` folder under the
 * systems root, known as `<id>@<version>`. Two refs are equal when both parts are.
 */
export class ModuleRef extends ValueObject<{ id: string; version: string }> {
  private constructor(value: { id: string; version: string }) {
    super(value);
  }

  static of(id: string, version: string): ModuleRef {
    return new ModuleRef({ id, version });
  }

  /** The module a campaign is pinned to. */
  static ofPin(pin: SystemModulePin): ModuleRef {
    return new ModuleRef({ id: pin.systemModuleId, version: pin.systemModuleVersion });
  }

  get id(): string {
    return this.value.id;
  }

  get version(): string {
    return this.value.version;
  }

  /** `<id>@<version>`, as the registry keys its modules and errors name them. */
  override toString(): string {
    return `${this.value.id}@${this.value.version}`;
  }
}
