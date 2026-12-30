/**
 * Een kolom- of rijkop krijgt alleen focus als je er met de pijltjes naartoe gaat
 * (knownbug 200). Zonder vaste tabindex blijft een muisklik op de kop de focus
 * aan het grid zelf geven, zoals altijd.
 */
export function focusHeader(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  el.tabIndex = -1;
  el.focus({ preventScroll: true });
  return true;
}

/** Bij het verlaten van de kop; niet als zijn menu opengaat, want daarna komt de focus terug. */
export function releaseHeader(el: HTMLElement): void { el.removeAttribute('tabindex'); }

/** Is deze kop met het toetsenbord gekozen? Dan hoort het menu bij de kop, niet bij de muis. */
export const headerHasFocus = (el: Element): boolean => document.activeElement === el;
