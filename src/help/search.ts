import type { HelpCommand, HelpSearchResult, HelpTopic } from './types';

/**
 * Help search (issue #148): finds buttons and help topics for what an
 * estimator types, in any of the UI languages.
 *
 * How a result is scored:
 * - The query is split into terms; English and Dutch filler words ("how do I",
 *   "hoe kan ik") are dropped unless nothing else is left.
 * - Each term gets the best of its matches over the fields of a result. Field
 *   weight: title/label 10, keywords 7 (buttons 6), headings 4, bold text 3,
 *   location 3, running text 1.5. Match quality: whole word 1, same word form
 *   0.9, synonym 0.6, word start 0.7, end of a compound 0.5, one typing error
 *   0.5, middle of a word 0.4, typing error in a word start 0.35.
 * - The term scores are summed and multiplied by (covered share of the query)²,
 *   so results that cover more of the words rank higher. A word that matches
 *   nearly every candidate ("estimate") counts half as much as a rare one.
 *   Words that appear in the same order as typed get a phrase bonus.
 * - Scripts without spaces (Chinese, Japanese, Thai, ...) match on substrings
 *   and, for longer runs, on pairs of characters.
 */

const MAX_COMMANDS = 8;
const MAX_TOPICS = 12;
/** Results scoring below this share of the best result of their kind are noise. */
const RELATIVE_CUTOFF = 0.12;
const SNIPPET_LENGTH = 150;
const SNIPPET_LEAD = 40;

// ---------------------------------------------------------------------------
// Normalising text

const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Hangul}ー]/u;
const LATIN = /\p{Script=Latin}/u;
const MARK = /\p{M}/u;
const MARKS = /\p{M}/gu;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const SPECIAL: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ı: 'i', þ: 'th', ς: 'σ' };

interface Normalized {
  text: string;
  /** For every index of `text` (plus one past the end): the index in the original string. */
  map: number[];
}

/**
 * Lower case, Latin accents removed (crème → creme), compatibility forms
 * folded (full-width letters, ligatures). Marks of other scripts stay: they
 * are part of the letter there.
 */
function normalizeWithMap(input: string): Normalized {
  let text = '';
  const map: number[] = [];
  let prevLatin = false;
  for (let i = 0; i < input.length;) {
    const cp = input.codePointAt(i)!;
    const width = cp > 0xffff ? 2 : 1;
    let out: string;
    if (cp < 128) {
      out = input[i].toLowerCase();
      prevLatin = (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122);
    } else {
      const ch = input.slice(i, i + width);
      if (MARK.test(ch)) {
        out = prevLatin ? '' : ch;
      } else {
        const lower = ch.toLowerCase();
        if (SPECIAL[lower]) {
          out = SPECIAL[lower];
          prevLatin = LATIN.test(out);
        } else {
          const decomposed = lower.normalize('NFKD');
          prevLatin = LATIN.test(decomposed[0] ?? '');
          out = prevLatin ? decomposed.replace(MARKS, '') : lower.normalize('NFKC');
        }
      }
    }
    for (let k = 0; k < out.length; k++) map.push(i);
    text += out;
    i += width;
  }
  map.push(input.length);
  return { text, map };
}

const normalize = (input: string) => normalizeWithMap(input).text;

interface Token {
  text: string;
  start: number;
  end: number;
  spaceless: boolean;
}

/** Words of a normalised string; runs of a script without spaces count as one token. */
function tokenize(s: string): Token[] {
  const out: Token[] = [];
  let start = 0;
  let kind = 0; // 0 none, 1 word, 2 spaceless run
  for (let i = 0; i < s.length;) {
    const cp = s.codePointAt(i)!;
    const width = cp > 0xffff ? 2 : 1;
    let k: number;
    if (cp < 128) {
      k = (cp >= 97 && cp <= 122) || (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) ? 1 : 0;
    } else {
      const ch = s.slice(i, i + width);
      if (MARK.test(ch)) k = kind;
      else if (SPACELESS.test(ch)) k = 2;
      else if (WORD_CHAR.test(ch)) k = 1;
      else k = 0;
    }
    if (k !== kind) {
      if (kind) out.push({ text: s.slice(start, i), start, end: i, spaceless: kind === 2 });
      start = i;
      kind = k;
    }
    i += width;
  }
  if (kind) out.push({ text: s.slice(start), start, end: s.length, spaceless: kind === 2 });
  return out;
}

// ---------------------------------------------------------------------------
// Word forms (no full stemmer: just enough for line/lines, regel/regels)

const LATIN_WORD = /^[a-z0-9]+$/;

/** Rough common form of an English or Dutch word: plural, -ing, -ed, -en and doubled letters removed. */
function stem(word: string): string {
  if (!LATIN_WORD.test(word)) return word;
  let w = word;
  if (w.length >= 4) {
    if (w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (w.endsWith('ied')) w = w.slice(0, -3) + 'y';
    else if (w.endsWith('ie')) w = w.slice(0, -2) + 'y';
    else if (w.length >= 6 && w.endsWith('ing')) w = w.slice(0, -3);
    else if (w.length >= 5 && w.endsWith('ed')) w = w.slice(0, -2);
    else if (w.length >= 5 && w.endsWith('en')) w = w.slice(0, -2);
    if (w.length >= 4 && w.endsWith('e')) w = w.slice(0, -1);
  }
  return w.replace(/(.)\1+/g, '$1');
}

/** Dutch separable verbs: "voeg ... toe" should find "toevoegen". */
const SEPARABLE = ['terug', 'over', 'door', 'neer', 'toe', 'aan', 'uit', 'mee', 'weg', 'bij', 'op', 'in', 'af'];

function separableStem(word: string): string | undefined {
  if (!word.endsWith('en') || !LATIN_WORD.test(word)) return undefined;
  for (const prefix of SEPARABLE) {
    if (word.length - prefix.length >= 4 && word.startsWith(prefix)) return stem(word.slice(prefix.length));
  }
  return undefined;
}

const STOP_WORDS = new Set([
  // English
  'a', 'an', 'the', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'it', 'its', 'is', 'are', 'am', 'be', 'was', 'were',
  'do', 'does', 'did', 'how', 'what', 'where', 'when', 'which', 'who', 'why', 'can', 'could', 'would', 'should',
  'will', 'shall', 'may', 'might', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'from', 'with', 'into', 'about', 'as',
  'and', 'or', 'but', 'if', 'then', 'so', 'this', 'that', 'these', 'those', 'there', 'here', 'want', 'need',
  'please', 'some', 'any', 'use', 'using', 'button', 's', 't', 'don', 'doesn', 'isn',
  // Dutch
  'de', 'het', 'een', 'ik', 'je', 'jij', 'u', 'wij', 'we', 'hij', 'zij', 'ze', 'mijn', 'jouw', 'uw', 'ons', 'onze',
  'hoe', 'wat', 'waar', 'wanneer', 'waarom', 'welk', 'welke', 'wie', 'kan', 'kun', 'kunt', 'kunnen', 'moet',
  'moeten', 'wil', 'wilt', 'willen', 'zou', 'zal', 'ben', 'zijn', 'wordt', 'worden', 'word', 'doe', 'doet',
  'doen', 'van', 'voor', 'met', 'op', 'aan', 'te', 'tot', 'om', 'naar', 'bij', 'uit', 'over', 'door', 'en', 'of',
  'maar', 'als', 'dan', 'dit', 'dat', 'deze', 'die', 'er', 'hier', 'daar', 'toe', 'af', 'mee', 'ook', 'nog',
  'even', 'graag', 'knop', 'iets', 'eens', 'gebruik', 'gebruiken',
]);

/** A few words estimators use for what the app calls differently. */
const SYNONYM_GROUPS = [
  ['row', 'line'],
  ['regel', 'rij'],
  ['delete', 'remove'],
  ['verwijderen', 'wissen'],
  ['price', 'cost'],
  ['prijs', 'kosten'],
  ['search', 'find'],
  ['zoeken', 'vinden'],
];
const SYNONYMS = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  const stems = group.map(stem);
  for (const s of stems) SYNONYMS.set(s, [...(SYNONYMS.get(s) ?? []), ...stems.filter((o) => o !== s)]);
}

// ---------------------------------------------------------------------------
// Prepared fields

interface Field {
  tokens: string[];
  stems: string[];
  alts: (string | undefined)[];
  set: Set<string>;
  stemSet: Set<string>;
  /** First word in reading order, for one-letter queries. */
  first: string;
  /** All words in order, space separated with spaces at both ends, for phrases and substrings. */
  seq: string;
  /** Match quality per term text: while typing, most terms repeat from the previous keystroke. */
  memo: Map<string, number>;
}

const MEMO_LIMIT = 400;

function prepareTokens(tokens: string[], seq: string): Field {
  const unique = [...new Set(tokens)];
  const stems = unique.map(stem);
  const alts = unique.map(separableStem);
  const stemSet = new Set<string>(stems);
  for (const a of alts) if (a) stemSet.add(a);
  return { tokens: unique, stems, alts, set: new Set(unique), stemSet, first: tokens[0] ?? '', seq, memo: new Map() };
}

function prepareField(text: string, normalized = normalize(text)): Field {
  const tokens = tokenize(normalized).map((t) => t.text);
  return prepareTokens(tokens, ` ${tokens.join(' ')} `);
}

/** Keywords are phrases; keep them apart in `seq` so a phrase cannot run across two of them. */
function prepareList(items: readonly string[]): Field {
  const lists = items.map((item) => tokenize(normalize(item)).map((t) => t.text));
  return prepareTokens(lists.flat(), ` ${lists.map((l) => l.join(' ')).join(' | ')} `);
}

/** Markdown to plain readable text: no front matter, markers, pipes or link syntax. */
export function stripMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\n?/, '').split('\n');
  const out: string[] = [];
  for (let line of lines) {
    if (/^\s*(```|~~~)/.test(line)) continue;
    if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)) continue; // table separator
    if (/^\s*([-*_]\s*){3,}$/.test(line)) continue; // horizontal rule
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      line = heading[1];
      if (!/[.:?!]$/.test(line)) line += '.';
    }
    line = line.replace(/^\s*>\s?/, '').replace(/^\s*([-*+]|\d+[.)])\s+/, '');
    if (line.includes('|')) {
      line = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((cell) => cell.trim()).filter(Boolean).join(' · ');
    }
    out.push(line);
  }
  return out.join(' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}])[*_]([^*_]+?)[*_](?=[^\p{L}\p{N}]|$)/gu, '$1$2')
    .replace(/[`*]/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

interface PreparedTopic {
  title: Field;
  keywords: Field;
  headings: Field;
  strong: Field;
  body: Field;
  plain: string;
  norm: Normalized;
  /** Built on first use, only for topics that need a snippet. */
  words?: Map<string, { stem: string; alt?: string; positions: number[] }>;
  /** Snippet hits per term text. */
  hitMemo: Map<string, { pos: number; q: number }[]>;
}

interface PreparedCommand {
  label: Field;
  keywords: Field;
  location: Field;
  shortcut?: string;
}

const topicCache = new WeakMap<HelpTopic, { source: readonly unknown[]; prepared: PreparedTopic }>();
const commandCache = new WeakMap<HelpCommand, { source: readonly unknown[]; prepared: PreparedCommand }>();

const sameSource = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function prepareTopic(topic: HelpTopic): PreparedTopic {
  // Keyed by the object and checked against its text, so another language or an edited topic is never served stale.
  const source = [topic.title, topic.body, ...topic.keywords];
  const cached = topicCache.get(topic);
  if (cached && sameSource(cached.source, source)) return cached.prepared;
  const headings: string[] = [];
  for (const m of topic.body.matchAll(/^\s{0,3}#{1,6}\s+(.+)$/gm)) headings.push(m[1].replace(/[#*_`]/g, ''));
  const strong: string[] = [];
  for (const m of topic.body.matchAll(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g)) strong.push(m[1] ?? m[2]);
  const plain = stripMarkdown(topic.body);
  const norm = normalizeWithMap(plain);
  const prepared: PreparedTopic = {
    title: prepareField(topic.title),
    keywords: prepareList(topic.keywords),
    headings: prepareList(headings),
    strong: prepareList(strong),
    body: prepareField(plain, norm.text),
    plain,
    norm,
    hitMemo: new Map(),
  };
  topicCache.set(topic, { source, prepared });
  return prepared;
}

function shortcutKey(text: string): string {
  return normalize(text).replace(/control/g, 'ctrl').replace(/cmd|command|⌘|meta/g, 'ctrl').replace(/option/g, 'alt').replace(/[\s+\-_]/g, '');
}

function prepareCommand(command: HelpCommand): PreparedCommand {
  const source = [command.label, command.location, command.shortcut, ...(command.keywords ?? [])];
  const cached = commandCache.get(command);
  if (cached && sameSource(cached.source, source)) return cached.prepared;
  const prepared: PreparedCommand = {
    label: prepareField(command.label),
    keywords: prepareList(command.keywords ?? []),
    location: prepareField(command.location),
    shortcut: command.shortcut ? shortcutKey(command.shortcut) : undefined,
  };
  commandCache.set(command, { source, prepared });
  return prepared;
}

// ---------------------------------------------------------------------------
// Query terms and matching

interface Term {
  text: string;
  stem: string;
  spaceless: boolean;
  synonyms: string[];
  /** Pairs of characters of a longer run without spaces. */
  bigrams?: string[];
}

function parseQuery(query: string): { terms: Term[]; phrases: string[] } {
  const tokens = tokenize(normalize(query));
  const words = tokens.map((t) => t.text);
  let kept = tokens.filter((t) => t.spaceless || !STOP_WORDS.has(t.text));
  if (!kept.length) kept = tokens;
  // A single letter next to real words is mostly noise ("ctrl s", "plan a").
  if (kept.some((t) => t.spaceless || t.text.length > 1)) kept = kept.filter((t) => t.spaceless || t.text.length > 1);
  const seen = new Set<string>();
  const terms: Term[] = [];
  for (const t of kept) {
    if (seen.has(t.text)) continue;
    seen.add(t.text);
    const s = stem(t.text);
    const term: Term = { text: t.text, stem: s, spaceless: t.spaceless, synonyms: t.spaceless ? [] : SYNONYMS.get(s) ?? [] };
    if (t.spaceless && t.text.length > 2) {
      term.bigrams = [];
      const chars = [...t.text];
      for (let i = 0; i + 1 < chars.length; i++) term.bigrams.push(chars[i] + chars[i + 1]);
    }
    terms.push(term);
  }
  const phrases = new Set<string>();
  if (words.length > 1) phrases.add(` ${words.join(' ')} `);
  if (terms.length > 1 && terms.every((t) => !t.spaceless)) phrases.add(` ${terms.map((t) => t.text).join(' ')} `);
  return { terms, phrases: [...phrases] };
}

/** True when a and b differ by at most one insertion, deletion, substitution or swap of neighbours. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Quality (0..1) of one word of the text for a term of two or more letters. */
function scoreToken(term: Term, tok: string, tokStem: string, tokAlt: string | undefined, infixMin: number): number {
  const t = term.text;
  const len = t.length;
  if (tok === t) return 1;
  if (tokStem === term.stem || tokAlt === term.stem) return 0.9;
  if (term.synonyms.length && (term.synonyms.includes(tokStem) || (tokAlt !== undefined && term.synonyms.includes(tokAlt)))) return 0.6;
  if (tok.length > len && tok.startsWith(t)) return 0.7;
  // One typing error rarely hits both of the first two letters; checking that first keeps this cheap.
  const fuzzy = len >= 5 && (tok[0] === t[0] || tok[1] === t[1]);
  if (fuzzy && Math.abs(tok.length - len) <= 1 && withinOneEdit(t, tok)) return 0.5;
  if (len >= 4 && tok.endsWith(t)) return 0.5;
  if (len >= infixMin && tok.includes(t)) return 0.4;
  if (fuzzy && tok.length > len
    && (withinOneEdit(t, tok.slice(0, len)) || withinOneEdit(t, tok.slice(0, len + 1)) || withinOneEdit(t, tok.slice(0, len - 1)))) return 0.35;
  return 0;
}

/**
 * Best match quality of a term in a field. `primary` fields (title, label,
 * keywords) also take a one-letter term as a whole word; `leading` fields
 * (title, label) also when their first word starts with it.
 */
function matchField(term: Term, field: Field, primary: boolean, leading: boolean, infixMin: number): number {
  let q = field.memo.get(term.text);
  if (q === undefined) {
    q = matchFieldUncached(term, field, primary, leading, infixMin);
    if (field.memo.size >= MEMO_LIMIT) field.memo.clear();
    field.memo.set(term.text, q);
  }
  return q;
}

function matchFieldUncached(term: Term, field: Field, primary: boolean, leading: boolean, infixMin: number): number {
  if (term.spaceless) {
    if (field.set.has(term.text)) return 1;
    if (field.seq.includes(term.text)) return 0.7;
    if (term.bigrams) {
      let found = 0;
      for (const b of term.bigrams) if (field.seq.includes(b)) found++;
      const share = found / term.bigrams.length;
      if (share >= 0.5) return 0.5 * share;
    }
    return 0;
  }
  if (term.text.length === 1) {
    if (!primary) return 0;
    if (field.set.has(term.text)) return 1;
    return leading && field.first.startsWith(term.text) ? 0.7 : 0;
  }
  if (field.set.has(term.text)) return 1;
  if (field.stemSet.has(term.stem)) return 0.9;
  let best = 0;
  for (let i = 0; i < field.tokens.length && best < 0.7; i++) {
    const q = scoreToken(term, field.tokens[i], field.stems[i], field.alts[i], infixMin);
    if (q > best) best = q;
  }
  return best;
}

interface WeightedField {
  field: Field;
  weight: number;
  primary: boolean;
  leading?: boolean;
  infixMin: number;
  /** Counts as "matched in the text" for the snippet. */
  text?: boolean;
}

interface Scored {
  /** Score per term (0 when the term does not match). */
  terms: number[];
  phrase: number;
  inText: boolean;
}

function scoreFields(terms: Term[], phrases: string[], fields: WeightedField[], phraseWeights: number[]): Scored {
  let inText = false;
  const perTerm = terms.map((term) => {
    let best = 0;
    let total = 0;
    for (const f of fields) {
      const q = matchField(term, f.field, f.primary, f.leading === true, f.infixMin);
      if (!q) continue;
      const s = q * f.weight;
      total += s;
      if (s > best) best = s;
      if (f.text) inText = true;
    }
    return best ? best + 0.15 * (total - best) : 0;
  });
  let phrase = 0;
  for (const p of phrases) {
    let bonus = 0;
    fields.forEach((f, i) => { if (phraseWeights[i] > bonus && f.field.seq.includes(p)) bonus = phraseWeights[i]; });
    phrase += bonus;
  }
  return { terms: perTerm, phrase, inText };
}

/**
 * Combine the term scores of every candidate. A term that matches nearly every
 * candidate ("estimate", "begroting") counts half as much as a rare one, both
 * in the sum and in the share of the query that a candidate covers.
 */
function combine(scored: Scored[], termCount: number): number[] {
  const n = scored.length;
  const weights: number[] = [];
  for (let t = 0; t < termCount; t++) {
    let df = 0;
    for (const s of scored) if (s.terms[t] > 0) df++;
    weights.push(n > 1 && df > 0 ? 1 - (0.5 * (df - 1)) / (n - 1) : 1);
  }
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  return scored.map((s) => {
    let sum = 0;
    let covered = 0;
    s.terms.forEach((value, t) => {
      if (value > 0) {
        sum += value * weights[t];
        covered += weights[t];
      }
    });
    if (!sum) return 0;
    const coverage = covered / totalWeight;
    return sum * coverage * coverage + s.phrase;
  });
}

// ---------------------------------------------------------------------------
// Snippet

/** Where a term occurs in the plain text of a topic, with its match quality. */
function termHits(prepared: PreparedTopic, term: Term): { pos: number; q: number }[] {
  const cached = prepared.hitMemo.get(term.text);
  if (cached) return cached;
  const found: { pos: number; q: number }[] = [];
  const text = prepared.norm.text;
  if (term.spaceless) {
    for (let p = text.indexOf(term.text); p >= 0; p = text.indexOf(term.text, p + 1)) found.push({ pos: p, q: 1 });
  } else if (term.text.length >= 2) {
    if (!prepared.words) {
      prepared.words = new Map();
      for (const t of tokenize(text)) {
        const word = prepared.words.get(t.text);
        if (word) word.positions.push(t.start);
        else prepared.words.set(t.text, { stem: stem(t.text), alt: separableStem(t.text), positions: [t.start] });
      }
    }
    for (const [w, word] of prepared.words) {
      const q = scoreToken(term, w, word.stem, word.alt, 4);
      if (q) for (const pos of word.positions) found.push({ pos, q });
    }
  }
  if (prepared.hitMemo.size >= MEMO_LIMIT) prepared.hitMemo.clear();
  prepared.hitMemo.set(term.text, found);
  return found;
}

function makeSnippet(prepared: PreparedTopic, terms: Term[]): string | undefined {
  const norm = prepared.norm;
  const hits: { pos: number; term: number; q: number }[] = [];
  terms.forEach((term, index) => {
    for (const h of termHits(prepared, term)) hits.push({ pos: h.pos, term: index, q: h.q });
  });
  if (!hits.length) return undefined;
  hits.sort((a, b) => a.pos - b.pos);

  // The window with the most (and best) different terms wins; the earliest on a tie.
  let anchor = hits[0].pos;
  let bestValue = -1;
  for (let i = 0; i < hits.length; i++) {
    const perTerm = new Map<number, number>();
    for (let j = i; j < hits.length && hits[j].pos - hits[i].pos < SNIPPET_LENGTH - SNIPPET_LEAD; j++) {
      perTerm.set(hits[j].term, Math.max(perTerm.get(hits[j].term) ?? 0, hits[j].q));
    }
    let value = 0;
    for (const q of perTerm.values()) value += 1 + q;
    if (value > bestValue) { bestValue = value; anchor = hits[i].pos; }
  }

  const plain = prepared.plain;
  const at = norm.map[anchor];
  let start = Math.max(0, at - SNIPPET_LEAD);
  let leading = start > 0;
  const sentence = Math.max(plain.lastIndexOf('. ', at - 1), plain.lastIndexOf('? ', at - 1), plain.lastIndexOf('! ', at - 1));
  if (sentence >= 0 && sentence + 2 >= at - SNIPPET_LEAD - 20 && sentence + 2 <= at) {
    start = sentence + 2;
    leading = false;
  } else if (leading) {
    const space = plain.indexOf(' ', start);
    if (space >= 0 && space < at) start = space + 1;
  }
  let end = Math.min(plain.length, start + SNIPPET_LENGTH);
  const trailing = end < plain.length;
  if (trailing) {
    const space = plain.lastIndexOf(' ', end);
    if (space > start + SNIPPET_LENGTH * 0.7) end = space;
  }
  const piece = plain.slice(start, end).trim().replace(/[\s,;:·—-]+$/, '');
  return `${leading ? '…' : ''}${piece}${trailing ? '…' : ''}`;
}

// ---------------------------------------------------------------------------

const TOPIC_PHRASE_WEIGHTS = [8, 5, 3, 2, 2];
const COMMAND_PHRASE_WEIGHTS = [8, 4, 2];

function looksLikeShortcut(query: string): string | undefined {
  const q = query.trim().toLowerCase();
  if (!/^(ctrl|control|shift|alt|cmd|command|option|meta|⌘)\b/.test(q) && !/^f\d{1,2}$/.test(q) && !/\S\+\S?/.test(q)) return undefined;
  return shortcutKey(q);
}

function rank<T extends { score: number; index: number }>(items: T[], max: number): T[] {
  const scored = items.filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  if (!scored.length) return [];
  const floor = scored[0].score * RELATIVE_CUTOFF;
  return scored.filter((x) => x.score >= floor).slice(0, max);
}

/**
 * Search the help topics and the app's buttons for a typed query. Returns the
 * buttons first, then the topics, each best first (at most 8 and 12); an empty
 * or blank query returns nothing.
 */
export function searchHelp(query: string, topics: readonly HelpTopic[], commands: readonly HelpCommand[]): HelpSearchResult[] {
  if (!query.trim()) return [];
  const { terms, phrases } = parseQuery(query);
  const shortcut = looksLikeShortcut(query);
  if (!terms.length && !shortcut) return [];

  const commandItems: { item: HelpCommand; score: number; index: number; extra: number }[] = [];
  const commandScores: Scored[] = [];
  const seenCommands = new Set<string>();
  commands.forEach((command, index) => {
    if (seenCommands.has(command.id)) return;
    seenCommands.add(command.id);
    const p = prepareCommand(command);
    commandScores.push(scoreFields(terms, phrases, [
      { field: p.label, weight: 10, primary: true, leading: true, infixMin: 3 },
      { field: p.keywords, weight: 6, primary: true, infixMin: 3 },
      { field: p.location, weight: 3, primary: false, infixMin: 3 },
    ], COMMAND_PHRASE_WEIGHTS));
    let extra = 0;
    if (shortcut && p.shortcut) {
      if (p.shortcut === shortcut) extra = 20;
      else if (shortcut.length >= 4 && p.shortcut.startsWith(shortcut)) extra = 4;
    }
    commandItems.push({ item: command, score: 0, index, extra });
  });
  combine(commandScores, terms.length).forEach((score, i) => { commandItems[i].score = score + commandItems[i].extra; });

  const topicItems: { item: HelpTopic; score: number; index: number; inText: boolean; prepared: PreparedTopic }[] = [];
  const topicScores: Scored[] = [];
  const seenTopics = new Set<string>();
  if (terms.length) {
    topics.forEach((topic, index) => {
      if (seenTopics.has(topic.id)) return;
      seenTopics.add(topic.id);
      const p = prepareTopic(topic);
      const scored = scoreFields(terms, phrases, [
        { field: p.title, weight: 10, primary: true, leading: true, infixMin: 3 },
        { field: p.keywords, weight: 7, primary: true, infixMin: 3 },
        { field: p.headings, weight: 4, primary: false, infixMin: 3, text: true },
        { field: p.strong, weight: 3, primary: false, infixMin: 3, text: true },
        { field: p.body, weight: 1.5, primary: false, infixMin: 4, text: true },
      ], TOPIC_PHRASE_WEIGHTS);
      topicScores.push(scored);
      topicItems.push({ item: topic, score: 0, index, inText: scored.inText, prepared: p });
    });
    combine(topicScores, terms.length).forEach((score, i) => { topicItems[i].score = score; });
  }

  const results: HelpSearchResult[] = rank(commandItems, MAX_COMMANDS).map(({ item }) => ({ kind: 'command', command: item }));
  for (const { item, inText, prepared } of rank(topicItems, MAX_TOPICS)) {
    const snippet = inText ? makeSnippet(prepared, terms) : undefined;
    results.push(snippet ? { kind: 'topic', topic: item, snippet } : { kind: 'topic', topic: item });
  }
  return results;
}
