import { useEffect, useRef } from 'react';
import { useAppStore } from '@/state/appStore';

/**
 * Open the find & replace panel of the estimate from outside the grid, such
 * as the find field in the ribbon (#190). When no estimate grid is on screen
 * (reports, spreadsheet …), switch to the estimate first; the grid opens the
 * panel as soon as it is mounted.
 */

const OPEN_FIND_EVENT = 'ocs-open-find';
let mountedGrids = 0;
/** When the last request waits for a grid; a grid mounted much later (no document open) ignores it. */
let pendingSince = 0;
const PENDING_MS = 3000;

export function requestFind(): void {
  if (mountedGrids > 0) {
    window.dispatchEvent(new Event(OPEN_FIND_EVENT));
    return;
  }
  pendingSince = Date.now();
  useAppStore.getState().setActiveContentTab('grid');
}

/** For the estimate grid: call `open` when the find panel is asked for. */
export function useFindRequest(open: () => void): void {
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    mountedGrids += 1;
    if (pendingSince && Date.now() - pendingSince < PENDING_MS) openRef.current();
    pendingSince = 0;
    const onRequest = () => openRef.current();
    window.addEventListener(OPEN_FIND_EVENT, onRequest);
    return () => {
      mountedGrids -= 1;
      window.removeEventListener(OPEN_FIND_EVENT, onRequest);
    };
  }, []);
}
