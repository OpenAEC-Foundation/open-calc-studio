import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * A callback that keeps its identity and always runs the latest version.
 * For event handlers passed to memoised children: they need no new render
 * when only the handler changed, and never act on an outdated estimate.
 * Not for functions that are called while rendering.
 */
export function useStableCallback<A extends unknown[], R>(callback: (...args: A) => R): (...args: A) => R {
  const latest = useRef(callback);
  useLayoutEffect(() => { latest.current = callback; });
  return useCallback((...args: A) => latest.current(...args), []);
}
