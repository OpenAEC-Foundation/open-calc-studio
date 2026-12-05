import type { HelpCommand, HelpSearchResult, HelpTopic } from './types';

/**
 * Search the help topics and the app's buttons for a typed query. Returns the
 * best matches first; an empty or blank query returns nothing.
 *
 * Placeholder matching (plain "contains") until the real ranking lands.
 */
export function searchHelp(query: string, topics: readonly HelpTopic[], commands: readonly HelpCommand[]): HelpSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results: HelpSearchResult[] = [];
  for (const command of commands) {
    if (command.label.toLowerCase().includes(needle)) results.push({ kind: 'command', command });
  }
  for (const topic of topics) {
    if (topic.title.toLowerCase().includes(needle) || topic.keywords.some((k) => k.includes(needle)) || topic.body.toLowerCase().includes(needle)) {
      results.push({ kind: 'topic', topic });
    }
  }
  return results;
}
