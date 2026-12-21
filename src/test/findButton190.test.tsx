import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { requestFind, useFindRequest } from '@/components/grid/findRequest';
import { useAppStore } from '@/state/appStore';

/** #190: the find button in the ribbon opens find & replace of the estimate. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Grid({ onOpen }: { onOpen: () => void }) {
  useFindRequest(onOpen);
  return null;
}

let node: HTMLDivElement;
let root: Root;

beforeEach(() => {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
});

afterEach(() => {
  act(() => root.unmount());
  node.remove();
});

describe('find button (#190)', () => {
  it('opens the panel of the grid on screen', () => {
    const onOpen = vi.fn();
    act(() => root.render(<Grid onOpen={onOpen} />));
    requestFind();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('without a grid on screen, switches to the estimate and opens the panel once it is there', () => {
    useAppStore.getState().setActiveContentTab('rapport');
    requestFind();
    expect(useAppStore.getState().activeContentTab).toBe('grid');
    const onOpen = vi.fn();
    act(() => root.render(<Grid onOpen={onOpen} />));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('a grid that appears long after the request does not open the panel', () => {
    vi.useFakeTimers();
    try {
      requestFind();
      vi.advanceTimersByTime(10_000);
      const onOpen = vi.fn();
      act(() => root.render(<Grid onOpen={onOpen} />));
      expect(onOpen).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
