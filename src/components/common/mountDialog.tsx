import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { getPortalTarget } from '@/lib/hostRoot';

/** Shows a window outside the React tree of the caller, whose own window (the File menu) may close meanwhile. */
export function mountDialog(render: (close: () => void) => ReactNode): void {
  const element = document.createElement('div');
  getPortalTarget().appendChild(element);
  const root = createRoot(element);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    // Not while React is still handling the click that closes it.
    setTimeout(() => { root.unmount(); element.remove(); });
  };
  root.render(render(close));
}
