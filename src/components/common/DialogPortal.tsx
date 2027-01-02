import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getHostRoot, getPortalTarget } from '@/lib/hostRoot';

/**
 * A dialog with its own frame, outside the app shell like `Modal`, so no parent can clip it or put
 * something over it. The wrapper has no box; it only hands down what the shell gave such a dialog:
 * its font, form controls in that font, and no text selection. The mobile layout has no shell.
 */
export function DialogPortal({ children }: { children: ReactNode }) {
  const shell = getHostRoot().querySelector('.calc-studio-shell') !== null;
  return createPortal(
    <div className={shell ? 'oa-app' : undefined} style={{ display: 'contents', userSelect: 'none', WebkitUserSelect: 'none' }}>{children}</div>,
    getPortalTarget(),
  );
}
