/** How long after the start the work begins when the browser cannot tell that it is idle (ms). */
const QUIET_AFTER_MS = 3000;

/** Do `work` in a quiet moment. Returns a function that calls it off. */
export function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(work, { timeout: 2 * QUIET_AFTER_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(work, QUIET_AFTER_MS);
  return () => clearTimeout(timer);
}
