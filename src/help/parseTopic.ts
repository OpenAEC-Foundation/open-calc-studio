import { isHelpSection } from './sections';
import type { HelpTopic } from './types';

/**
 * Parse one topic file. A topic starts with a front matter block:
 *
 *   ---
 *   title: Your first estimate
 *   section: start
 *   order: 20
 *   keywords: new, begin, sample
 *   ---
 *
 * Throws on a missing or unknown field, so a broken topic fails the content
 * test instead of silently disappearing from the contents list.
 */
export function parseTopic(id: string, lang: string, raw: string): HelpTopic {
  const text = raw.replace(/\r/g, '').replace(/^﻿/, '');
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) throw new Error(`help topic ${lang}/${id}: front matter missing`);

  const fields: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    if (!line.trim()) continue;
    const colon = line.indexOf(':');
    if (colon < 1) throw new Error(`help topic ${lang}/${id}: cannot read front matter line "${line}"`);
    fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }

  const { title, section } = fields;
  if (!title) throw new Error(`help topic ${lang}/${id}: title missing`);
  if (!section || !isHelpSection(section)) throw new Error(`help topic ${lang}/${id}: unknown section "${section ?? ''}"`);
  const order = Number(fields.order);
  if (!Number.isFinite(order)) throw new Error(`help topic ${lang}/${id}: order must be a number`);

  return {
    id,
    lang,
    title,
    section,
    order,
    keywords: (fields.keywords ?? '').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean),
    body: text.slice(match[0].length).trim(),
  };
}
