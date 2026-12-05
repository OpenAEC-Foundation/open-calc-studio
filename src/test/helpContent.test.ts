import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTopic } from '@/help/parseTopic';
import { getTopics, HELP_LANGUAGES } from '@/help/content';

/**
 * The help topics are plain files that many hands write. These checks keep a
 * broken file, a dead link between topics or a Dutch page without an English
 * source from reaching the app (rules: src/help/AUTHORING.md).
 */

const topicsDir = join(process.cwd(), 'src', 'help', 'topics');
const languages = readdirSync(topicsDir);
const files = languages.flatMap((lang) =>
  readdirSync(join(topicsDir, lang)).map((file) => ({ lang, file, id: file.replace(/\.md$/, '') })));
const englishIds = new Set(files.filter((f) => f.lang === 'en').map((f) => f.id));
const read = (lang: string, file: string) => readFileSync(join(topicsDir, lang, file), 'utf8');

describe('help topics', () => {
  it('has English as the source language', () => {
    expect(languages).toContain('en');
    expect([...HELP_LANGUAGES].sort()).toEqual([...languages].sort());
  });

  it.each(files)('$lang/$file is a valid topic', ({ lang, file, id }) => {
    expect(file).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.md$/);
    const topic = parseTopic(id, lang, read(lang, file));
    expect(topic.body.length).toBeGreaterThan(0);
    expect(topic.body, 'the page shows the title itself; start headings at ##').not.toMatch(/^#\s/m);
    expect(topic.body, 'no HTML, images or code blocks').not.toMatch(/<[a-z][^>]*>|!\[|^```/m);
  });

  it.each(files.filter((f) => f.lang !== 'en'))('$lang/$file follows its English source', ({ lang, file, id }) => {
    expect(englishIds.has(id), `${lang}/${file} has no topics/en/${file}`).toBe(true);
    const own = parseTopic(id, lang, read(lang, file));
    const english = parseTopic(id, 'en', read('en', file));
    expect({ section: own.section, order: own.order }).toEqual({ section: english.section, order: english.order });
  });

  it.each(files)('$lang/$file links only to existing topics', ({ lang, file }) => {
    const targets = [...read(lang, file).matchAll(/\]\(help:([^)]*)\)/g)].map((m) => m[1]);
    expect(targets.filter((target) => !englishIds.has(target))).toEqual([]);
  });

  it('falls back to English for a language without its own text', () => {
    const fallback = getTopics('xx');
    expect(fallback.length).toBe(englishIds.size);
    expect(fallback.every((topic) => topic.lang === 'en')).toBe(true);
  });
});
