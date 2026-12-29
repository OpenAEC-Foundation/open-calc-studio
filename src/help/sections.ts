import type { HelpSectionId } from './types';

/** Groups of the contents list in display order; titles live in the `help` namespace (`sections.<id>`). */
export const HELP_SECTIONS: readonly HelpSectionId[] = [
  'start',
  'estimate',
  'execution',
  'files',
  'reports',
  'models',
  'review',
  'workspace',
  'reference',
];

export function isHelpSection(value: string): value is HelpSectionId {
  return (HELP_SECTIONS as readonly string[]).includes(value);
}
