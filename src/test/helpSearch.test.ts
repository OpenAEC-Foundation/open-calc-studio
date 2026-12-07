import { describe, expect, it } from 'vitest';
import { getTopics } from '@/help/content';
import { searchHelp } from '@/help/search';
import type { HelpCommand, HelpSearchResult, HelpTopic } from '@/help/types';

function topic(id: string, title: string, keywords: string[] = [], body = 'Nothing special here.', lang = 'en'): HelpTopic {
  return { id, lang, title, section: 'estimate', order: 0, keywords, body };
}

function command(id: string, label: string, extra: Partial<HelpCommand> = {}): HelpCommand {
  return { id, label, location: 'Home › Edit', ...extra };
}

const topicIds = (results: HelpSearchResult[]) => results.flatMap((r) => (r.kind === 'topic' ? [r.topic.id] : []));
const commandIds = (results: HelpSearchResult[]) => results.flatMap((r) => (r.kind === 'command' ? [r.command.id] : []));
const snippetOf = (results: HelpSearchResult[], id: string) =>
  results.find((r): r is Extract<HelpSearchResult, { kind: 'topic' }> => r.kind === 'topic' && r.topic.id === id)?.snippet;

describe('searchHelp: ranking', () => {
  it('ranks title over keywords over headings over running text', () => {
    const topics = [
      topic('body', 'Other things', [], 'Here the budget is mentioned once.'),
      topic('heading', 'Some page', [], '## Budget\n\nText.'),
      topic('keyword', 'Another page', ['budget']),
      topic('title', 'Budget overview'),
    ];
    expect(topicIds(searchHelp('budget', topics, []))).toEqual(['title', 'keyword', 'heading', 'body']);
  });

  it('ranks a whole word over a word start over the middle of a word', () => {
    const topics = [topic('middle', 'Trademarks'), topic('prefix', 'Markup'), topic('whole', 'Mark')];
    expect(topicIds(searchHelp('mark', topics, []))).toEqual(['whole', 'prefix', 'middle']);
  });
});

describe('searchHelp: several words', () => {
  const topics = [
    topic('excel', 'Excel files'),
    topic('copy', 'Something', ['copy']),
    topic('all', 'Editing', [], 'Select rows, copy them and paste them into Excel.'),
  ];

  it('puts the topic that covers every word first', () => {
    expect(topicIds(searchHelp('copy rows excel', topics, []))[0]).toBe('all');
  });

  it('still returns partial matches, more words first', () => {
    const ids = topicIds(searchHelp('copy rows pizza', topics, []));
    expect(ids[0]).toBe('all');
    expect(ids).toContain('copy');
  });
});

describe('searchHelp: whole questions', () => {
  const topics = [
    topic('how', 'How it works', [], 'What you do is up to you. I can do a lot.'),
    topic('rows', 'Rows and structure', ['add row', 'insert', 'calculation line'], '## Adding rows\n\nClick **Add row**.'),
    topic('hoe', 'Hoe het werkt', [], 'Wat je doet, kan ik niet zeggen. Een regel is een regel.', 'nl'),
    topic('regels', 'Regels en opbouw', ['regel toevoegen', 'invoegen'], '## Regels toevoegen\n\nKlik op **Regel toevoegen**.', 'nl'),
  ];
  const commands = [command('add-row', 'Add row'), command('how-btn', 'How to'), command('nl-add', 'Regel toevoegen')];

  it('answers an English question', () => {
    const results = searchHelp('how do I add a line', topics, commands);
    expect(topicIds(results)[0]).toBe('rows');
    expect(commandIds(results)[0]).toBe('add-row');
    expect(commandIds(results)).not.toContain('how-btn');
  });

  it('answers a Dutch question (separable verb "voeg ... toe")', () => {
    const results = searchHelp('hoe voeg ik een regel toe', topics, commands);
    expect(topicIds(results)[0]).toBe('regels');
    expect(commandIds(results)[0]).toBe('nl-add');
    expect(topicIds(results)).not.toContain('how');
  });

  it('still searches when the query is only filler words', () => {
    expect(topicIds(searchHelp('how', topics, []))[0]).toBe('how');
  });
});

describe('searchHelp: forgiving input', () => {
  it('ignores case and Latin accents both ways', () => {
    expect(topicIds(searchHelp('CREME', [topic('c', 'Crème brûlée')], []))).toEqual(['c']);
    expect(topicIds(searchHelp('kopiëren', [topic('k', 'Kopieren en plakken')], []))).toEqual(['k']);
  });

  it('tolerates one typing error in a longer word', () => {
    const topics = [topic('m', 'Measurement lines'), topic('o', 'Other')];
    expect(topicIds(searchHelp('mesurement', topics, []))).toEqual(['m']);
    expect(topicIds(searchHelp('measurment', topics, []))).toEqual(['m']);
    expect(topicIds(searchHelp('mesure', topics, []))).toEqual(['m']);
  });

  it('accepts simple word forms', () => {
    expect(topicIds(searchHelp('lines', [topic('l', 'Add a line')], []))).toEqual(['l']);
    expect(topicIds(searchHelp('regels', [topic('r', 'Een regel verwijderen', [], 'x', 'nl')], []))).toEqual(['r']);
    expect(topicIds(searchHelp('copying', [topic('c', 'Copy rows')], []))).toEqual(['c']);
  });
});

describe('searchHelp: every UI language', () => {
  const commands = [
    command('zh-copy', '复制行'),
    command('ja-save-as', '名前を付けて保存'),
    command('ar-save', 'حفظ الملف'),
    command('th-save-as', 'บันทึกเป็น'),
    command('hi-save', 'सहेजें'),
    command('hi-help', 'सहायता'),
    command('ru-rows', 'Добавить строку'),
  ];

  it('finds labels in scripts without spaces by substring', () => {
    expect(commandIds(searchHelp('复制', [], commands))).toEqual(['zh-copy']);
    expect(commandIds(searchHelp('保存', [], commands))).toEqual(['ja-save-as']);
    expect(commandIds(searchHelp('บันทึก', [], commands))).toEqual(['th-save-as']);
    // A longer phrase that only partly overlaps the label ("how to copy rows").
    expect(commandIds(searchHelp('如何复制行', [], commands))).toEqual(['zh-copy']);
  });

  it('keeps marks of other scripts and finds right-to-left and Cyrillic words', () => {
    expect(commandIds(searchHelp('सहेजें', [], commands))).toEqual(['hi-save']);
    expect(commandIds(searchHelp('حفظ', [], commands))).toEqual(['ar-save']);
    expect(commandIds(searchHelp('СТРОКУ', [], commands))).toEqual(['ru-rows']);
  });
});

describe('searchHelp: buttons', () => {
  const commands = [
    command('loc', 'Something', { location: 'Insert › Tables' }),
    command('kw', 'Other thing', { keywords: ['table'] }),
    command('label', 'Insert table'),
    command('save', 'Save', { shortcut: 'Ctrl+S', location: 'File' }),
    command('save-as', 'Save As', { shortcut: 'Ctrl+Shift+S', location: 'File' }),
  ];

  it('ranks label over keywords over location', () => {
    expect(commandIds(searchHelp('table', [], commands))).toEqual(['label', 'kw', 'loc']);
  });

  it('matches a typed key combination on the shortcut', () => {
    expect(commandIds(searchHelp('ctrl+s', [], commands))[0]).toBe('save');
    expect(commandIds(searchHelp('Ctrl S', [], commands))[0]).toBe('save');
    expect(commandIds(searchHelp('ctrl+shift+s', [], commands))[0]).toBe('save-as');
  });

  it('prefers the exact label for "save as"', () => {
    expect(commandIds(searchHelp('save as', [], commands))[0]).toBe('save-as');
  });
});

describe('searchHelp: snippet', () => {
  const body = [
    '---',
    'title: should never show',
    '---',
    '## Introduction',
    '',
    'This page has a long introduction about many things that are not relevant to the question at all, and it keeps going for a while so the match sits far away.',
    '',
    '| Key | Action |',
    '| --- | ------ |',
    '| `Ctrl+K` | Opens the **calibration** dialog |',
    '',
    'To set the scale, use [the scale tool](help:pdf) and click **Calibrate** on two points of a known distance. After that every length you measure is in metres and you can trust the totals. The scale is saved with the drawing, so the next time you open it you do not have to calibrate again.',
  ].join('\n');
  const topics = [topic('pdf', 'Drawings', [], body), topic('title-only', 'Calibrate the tool')];

  it('shows a readable piece of text around the match, without Markdown', () => {
    const snippet = snippetOf(searchHelp('known distance', topics, []), 'pdf');
    expect(snippet).toBeDefined();
    expect(snippet).toContain('known distance');
    expect(snippet).not.toMatch(/\*\*|#|\||\]\(|`|---|should never show/);
    expect(snippet!.length).toBeGreaterThanOrEqual(60);
    expect(snippet!.length).toBeLessThanOrEqual(165);
    expect(snippet).toMatch(/…$/);
    // Cut on word boundaries.
    expect(snippet!.replace(/^…|…$/g, '').trim()).toMatch(/^\S.*\S$/);
  });

  it('gives no snippet when only the title or keywords match', () => {
    const results = searchHelp('calibrate tool', [topic('title-only', 'Calibrate the tool', ['scale'])], []);
    expect(topicIds(results)).toEqual(['title-only']);
    expect(snippetOf(results, 'title-only')).toBeUndefined();
  });
});

describe('searchHelp: limits', () => {
  it('returns nothing for an empty or blank query', () => {
    const topics = [topic('a', 'Anything')];
    expect(searchHelp('', topics, [command('x', 'Anything')])).toEqual([]);
    expect(searchHelp('   ', topics, [command('x', 'Anything')])).toEqual([]);
  });

  it('does not return everything for one letter', () => {
    const topics = Array.from({ length: 10 }, (_, i) => topic(`t${i}`, `Some help page ${i}`, ['estimate'], 'Every text has the letter e.'));
    const results = searchHelp('e', topics, [command('c', 'Delete')]);
    expect(results).toEqual([]);
    expect(topicIds(searchHelp('s', topics, []))).toHaveLength(10); // titles that start with the letter
  });

  it('caps buttons at 8 and topics at 12, without duplicates', () => {
    const commands = Array.from({ length: 20 }, (_, i) => command(`c${i}`, `Price item ${i}`));
    commands.push(command('c0', 'Price item duplicate'));
    const topics = Array.from({ length: 30 }, (_, i) => topic(`t${i}`, `Price page ${i}`));
    topics.push(topic('t0', 'Price page duplicate'));
    const results = searchHelp('price', topics, commands);
    expect(commandIds(results)).toHaveLength(8);
    expect(topicIds(results)).toHaveLength(12);
    expect(new Set(commandIds(results)).size).toBe(8);
    expect(new Set(topicIds(results)).size).toBe(12);
    // Buttons come first.
    expect(results.slice(0, 8).every((r) => r.kind === 'command')).toBe(true);
  });
});

describe('searchHelp: speed and fresh data', () => {
  const words = 'estimate price quantity row chapter labour rate markup export import drawing measure scale report print variant'.split(' ');
  const makeTopics = (lang: string) => Array.from({ length: 30 }, (_, i) => topic(
    `t${i}`, `Topic ${i} ${words[i % words.length]}`, [words[(i + 3) % words.length], 'keyword'],
    Array.from({ length: 60 }, (_, j) => `## Part ${j}\n\nSome **bold** text about ${words[(i + j) % words.length]} and other things in sentence ${j}.`).join('\n\n'),
    lang,
  ));
  const commands = Array.from({ length: 150 }, (_, i) => command(`c${i}`, `Button ${words[i % words.length]} ${i}`, { keywords: [words[(i + 5) % words.length]] }));

  it('stays well under 10 ms per keystroke', () => {
    const topics = makeTopics('en');
    // Preparing the texts once is allowed: do that with an unrelated query first.
    searchHelp('zzz', topics, commands);
    // Every query below is new, so the per-word memo does not flatter the time.
    const queries = ['p', 'pr', 'pri', 'pric', 'price', 'price r', 'price ro', 'price row', 'how do i export a report',
      'mesurement scale', 'ctrl+s', '复制', 'labour rate', 'chapter quantity', 'markup variant', 'drawing measure',
      'importing', 'printed', 'estimates', 'reprt'];
    const times: number[] = [];
    for (const q of queries) {
      const start = performance.now();
      searchHelp(q, topics, commands);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    // Median, so a busy test machine does not make this flaky.
    expect(times[Math.floor(times.length / 2)]).toBeLessThan(10);
  });

  it('does not serve stale data for a new topics array', () => {
    expect(topicIds(searchHelp('kozijn', [topic('a', 'Window')], []))).toEqual([]);
    expect(topicIds(searchHelp('kozijn', [topic('a', 'Kozijn', [], 'x', 'nl')], []))).toEqual(['a']);
  });
});

describe('searchHelp: real help topics', () => {
  const top3 = (lang: string, query: string) => topicIds(searchHelp(query, getTopics(lang), [])).slice(0, 3);

  it.each([
    ['how do I save my estimate', ['save-and-recover']],
    ['import an excel file', ['import']],
    ['keyboard shortcuts', ['shortcuts']],
    ['how do I add a line', ['structure', 'first-estimate']],
    ['mesurement', ['measurement']],
    ['print a report', ['reports']],
  ])('en: "%s"', (query, expected) => {
    expect(top3('en', query).some((id) => expected.includes(id))).toBe(true);
  });

  it.each([
    ['hoe kan ik mijn begroting opslaan', ['save-and-recover']],
    ['excel bestand importeren', ['import']],
    ['sneltoetsen', ['shortcuts']],
    ['hoe voeg ik een regel toe', ['structure', 'first-estimate']],
    ['rapport afdrukken', ['reports']],
  ])('nl: "%s"', (query, expected) => {
    expect(top3('nl', query).some((id) => expected.includes(id))).toBe(true);
  });

  it('gives clean snippets for real texts', () => {
    const results = searchHelp('backup', getTopics('en'), []);
    for (const r of results) {
      if (r.kind === 'topic' && r.snippet) expect(r.snippet).not.toMatch(/\*\*|\]\(|`|^#|\s#\s|\|/);
    }
  });
});
