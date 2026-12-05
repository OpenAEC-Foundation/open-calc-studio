import { parseTopic } from './parseTopic';
import { HELP_SECTIONS } from './sections';
import type { HelpTopic } from './types';

/**
 * All help topics, bundled with the app so help works offline. This module is
 * only reached through a dynamic import (the help page loads it on first
 * open), which keeps the texts out of the start-up chunk.
 */
const files = import.meta.glob('./topics/*/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const byLanguage = new Map<string, Map<string, HelpTopic>>();
for (const [path, raw] of Object.entries(files)) {
  const match = /\.\/topics\/([^/]+)\/([^/]+)\.md$/.exec(path);
  if (!match) continue;
  const [, lang, id] = match;
  if (!byLanguage.has(lang)) byLanguage.set(lang, new Map());
  byLanguage.get(lang)!.set(id, parseTopic(id, lang, raw));
}

/** Languages that have their own topic texts. */
export const HELP_LANGUAGES: readonly string[] = [...byLanguage.keys()].sort();

/**
 * Every topic for a UI language, in contents order. English is the source: a
 * topic that is not written in `lang` comes back in English (`topic.lang` tells which).
 */
export function getTopics(lang: string): HelpTopic[] {
  const base = (lang || 'en').split('-')[0];
  const english = byLanguage.get('en') ?? new Map<string, HelpTopic>();
  const own = byLanguage.get(base) ?? english;
  return [...english.values()]
    .map((topic) => own.get(topic.id) ?? topic)
    .sort((a, b) =>
      HELP_SECTIONS.indexOf(a.section) - HELP_SECTIONS.indexOf(b.section)
      || a.order - b.order
      || a.title.localeCompare(b.title));
}
