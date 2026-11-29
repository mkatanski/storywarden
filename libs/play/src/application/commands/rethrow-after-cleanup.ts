/**
 * Runs `cleanup` as best effort after `error` stopped a flow, then rethrows `error`: the caller reads
 * what stopped the flow, never a failure of its cleanup.
 */
export async function rethrowAfterCleanup(
  error: unknown,
  cleanup: () => Promise<unknown>
): Promise<never> {
  try {
    await cleanup();
  } catch {
    // The original failure is the one to report.
  }

  throw error;
}
