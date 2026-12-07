// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getTopics } from '@/help/content';
import { HELP_SECTIONS } from '@/help/sections';

/**
 * The user guides in docs/ are written from the help topics by
 * scripts/generate-help-docs.mjs (issue #148). These checks fail when a topic
 * changed and the guides were not written again: run `npm run docs:help`.
 */
interface GuideTopic { id: string; title: string; section: string; order: number; body: string }
interface Generator {
  SECTION_ORDER: string[];
  GUIDES: Record<string, { file: string; title: string; contents: string }>;
  buildGuide: (lang: string) => string;
  renderGuide: (lang: string, topics: GuideTopic[], sectionTitles: Record<string, string>, options?: { screenshot?: boolean }) => string;
}
// Loaded by path, so tsc does not pull the script into the src project.
const generator = (await import(/* @vite-ignore */ pathToFileURL(join(process.cwd(), 'scripts/generate-help-docs.mjs')).href)) as Generator;

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8').replace(/\r/g, '');

/** The anchors GitHub gives the headings of a Markdown file, in order. */
function headingAnchors(markdown: string): string[] {
  const seen = new Map<string, number>();
  return markdown.split('\n').filter((line) => /^#{1,6} /.test(line)).map((line) => {
    const plain = line.replace(/^#+ /, '').replace(/[*`]/g, '').trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
    const count = seen.get(plain) ?? 0;
    seen.set(plain, count + 1);
    return count ? `${plain}-${count}` : plain;
  });
}

describe('user guides written from the help topics', () => {
  it('uses the section order of the help page', () => {
    expect(generator.SECTION_ORDER).toEqual([...HELP_SECTIONS]);
  });

  for (const lang of ['en', 'nl']) {
    const guide = generator.GUIDES[lang];

    it(`${guide.file} is up to date (run "npm run docs:help" after changing a topic)`, () => {
      expect(read(guide.file)).toBe(generator.buildGuide(lang));
    });

    it(`${guide.file} holds every topic once, and its links lead somewhere`, () => {
      const text = read(guide.file);
      const lines = text.split('\n');
      const topics = getTopics(lang);
      expect(topics.length).toBeGreaterThan(0);
      for (const topic of topics) {
        expect(topic.lang, topic.id).toBe(lang);
        expect(lines.filter((line) => line === `## ${topic.title}`), topic.id).toHaveLength(1);
      }
      expect(lines.filter((line) => line.startsWith('## '))).toHaveLength(topics.length + 1); // + the contents list
      expect(text).not.toContain('](help:');
      const anchors = new Set(headingAnchors(text));
      const links = [...text.matchAll(/\]\(#([^)]+)\)/g)].map((match) => match[1]);
      expect(links.length).toBeGreaterThanOrEqual(topics.length);
      for (const link of links) expect(anchors, link).toContain(link);
    });
  }

  it('moves topic headings one level down and links to the right chapter when a heading repeats', () => {
    const topics: GuideTopic[] = [
      { id: 'b', title: 'Export', section: 'files', order: 10, body: 'See [first](help:a).' },
      { id: 'a', title: 'First steps', section: 'start', order: 10, body: 'Intro.\n\n## Export\n\n### Detail\n\nMore in [export](help:b).' },
    ];
    const text = generator.renderGuide('en', topics, { start: 'Getting started', files: 'Files' }, { screenshot: false });
    expect(text).not.toContain('![');
    expect(text.indexOf('## First steps')).toBeLessThan(text.indexOf('\n## Export'));
    expect(text).toContain('### Export\n');
    expect(text).toContain('#### Detail\n');
    // The chapter "Export" comes after the part "Export" of the first topic, so it gets -1.
    expect(text).toContain('More in [export](#export-1).');
    expect(text).toContain('See [first](#first-steps).');
    expect(text).toContain('- Getting started\n  - [First steps](#first-steps)\n- Files\n  - [Export](#export-1)\n');
  });

  it('refuses a link to a topic that does not exist and a section it does not know', () => {
    const topic = (extra: Partial<GuideTopic>): GuideTopic => ({ id: 'a', title: 'A', section: 'start', order: 1, body: 'x', ...extra });
    expect(() => generator.renderGuide('en', [topic({ body: '[gone](help:nowhere)' })], {})).toThrow(/unknown topic "nowhere"/);
    expect(() => generator.renderGuide('en', [topic({ section: 'other' })], {})).toThrow(/SECTION_ORDER/);
  });
});
