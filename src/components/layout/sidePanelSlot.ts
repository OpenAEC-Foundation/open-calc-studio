import { createContext } from 'react';

/**
 * The place at the right edge of the window where Properties normally is.
 * A view with a panel of its own shows it there instead, so there is always
 * one panel, at the same height and with the same bar when it is folded.
 */
export interface SidePanelSlot {
  /** Null until the place is on screen. */
  element: HTMLElement | null;
  /** The width the panel takes now, so what floats over the window stays clear of it. */
  onWidth: (width: number) => void;
}

/** Without a provider the view draws its panel in its own place. */
export const SidePanelContext = createContext<SidePanelSlot | null>(null);
