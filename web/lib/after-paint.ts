/**
 * Resolves just after the browser has painted the next frame.
 *
 * Await this between "show that the click worked" (a state change) and heavy
 * work (building a transaction, opening the wallet picker). Without it, that
 * work runs before the paint and the button looks stuck for a moment.
 */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    // requestAnimationFrame runs just before the paint; the timer just after it.
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}
