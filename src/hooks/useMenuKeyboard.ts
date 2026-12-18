import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

const ITEMS = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';

/** The enabled items of one menu level (items of a nested menu belong to that menu). */
export function menuItemsOf(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(ITEMS)].filter(
    (el) => el.closest('[role="menu"]') === menu && !(el as HTMLButtonElement).disabled,
  );
}

/**
 * Keyboard for a floating menu (`role="menu"`): the focus goes into the menu
 * when it opens, the arrow keys, Home and End walk the items, Escape closes,
 * and the focus goes back to where it was. Returns the `onKeyDown` for the menu.
 */
export function useMenuKeyboard(ref: RefObject<HTMLElement | null>, onClose: () => void, open = true) {
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const menu = ref.current;
    if (!open || !menu) return;
    const previous = document.activeElement;
    (menuItemsOf(menu)[0] ?? menu).focus({ preventScroll: true });
    return () => {
      // Only when the focus was still in the menu: an action may have moved it on purpose.
      const active = document.activeElement;
      const lost = !active || active === document.body || menu.contains(active);
      if (lost && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open, ref]);

  return (event: KeyboardEvent<HTMLElement>) => {
    const root = ref.current;
    if (!root) return;
    // The keys are for the menu, not for what lies under it (the grid moves its cursor on arrows).
    if (!event.ctrlKey && !event.metaKey && event.key !== 'F1') event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close.current(); return; }
    const target = event.target as HTMLElement;
    // Arrows inside a select or text field belong to that control.
    if (target.matches('select, textarea, input:not([type="checkbox"]):not([type="radio"])')) return;
    const menu = target.closest<HTMLElement>('[role="menu"]') ?? root;
    const items = menuItemsOf(menu);
    if (!items.length) return;
    const index = items.indexOf(target);
    const go = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length].focus(); };
    if (event.key === 'ArrowDown') go(index + 1);
    else if (event.key === 'ArrowUp') go(index < 0 ? -1 : index - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(-1);
  };
}
