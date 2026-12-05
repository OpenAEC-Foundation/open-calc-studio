import type { HelpCommand } from './types';

/**
 * The buttons the help search can find, with labels in the current UI language.
 * Placeholder: empty until the button finder lands.
 */
export function listCommands(): HelpCommand[] {
  return [];
}

/**
 * Bring a button into view and make it stand out: switch to its ribbon tab,
 * scroll it into view and highlight it briefly. The caller closes the File
 * menu first. Unknown ids do nothing.
 */
export function showCommand(_id: string): void {
  // Placeholder until the button finder lands.
}
