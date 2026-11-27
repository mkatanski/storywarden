import type { Storage } from '#composition/index.js';

/** Closes the storage's database connection; closing it again does nothing. */
export function closeStorage(storage: Storage): void {
  if (storage.db.open) {
    storage.db.close();
  }
}
