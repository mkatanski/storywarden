/** A promise and the function that resolves it, for a spec that releases a step itself. */
export function latch() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { opened, open };
}
