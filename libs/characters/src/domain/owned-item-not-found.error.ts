/** No owned item instance has the id. */
export class OwnedItemNotFoundError extends Error {
  override readonly name = 'OwnedItemNotFoundError';

  constructor(itemInstanceId: string) {
    super(`Owned item not found: ${itemInstanceId}`);
  }
}
