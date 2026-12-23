/**
 * Find commands by a few English words, best first (#236). The same search as `openaec-command` in the OpenAEC Blueprint
 * (`rank.rs`), rule for rule, so that the app and the OpenAEC launcher find the same. Change it there first.
 *
 * Every word counts by how rare it is (BM25). A word in the id or the search words weighs more than one in the description,
 * `scheduleTask` is two words, `tasks` finds `task`, and `postpone` finds `shift`. A command does not need all words.
 */
export interface Entry { id: string; description: string; keywords: string[] }

/** Words that say nothing about what a command does. */
const SKIP = new Set('a an and are as at be by do for from has have how i in into is it its make my of on or our some something that the their this to we what which with'.split(' '));

/** Words that mean the same. Each line is a group; a word can be in more than one. */
const SAME = [
  'add new create insert',
  'remove delete clear erase',
  'change edit update modify set adjust',
  'shift move postpone delay reschedule',
  'link connect relationship dependency',
  'unlink disconnect',
  'copy duplicate clone',
  'show display view see',
  'hide conceal',
  'find search look locate',
  'open load',
  'save store write',
  'print export pdf',
  'import read',
  'undo revert',
  'compare difference deviation deviate',
  'late behind delay overrun',
  'finish done complete end',
  'start begin',
  'progress percent status',
  'split divide interrupt interruption',
  'join merge combine union',
  'rename name title',
  'assign allocate assignment',
  'calculate compute recalculate',
  'check validate verify',
  'picture image screenshot',
  'enlarge zoom scale',
  'order sort arrange',
];

/** How much a word counts that only means the same. */
const MEANS = 0.6;
/** How much more a word in the id or the search words counts than one in the description. */
const NAME = 3;
const ENDINGS = [['ies', 'y'], ['ing', ''], ['ed', ''], ['es', ''], ['s', '']];

/** The base of a word: `tasks`, `scheduling` and `scheduled` find `task` and `schedule`. */
function stem(word: string): string {
  const cut = ENDINGS.find(([end]) => word.endsWith(end) && word.length - end.length >= 3);
  const base = cut ? word.slice(0, -cut[0].length) + cut[1] : word;
  return base.length > 3 ? base.replace(/e+$/, '') : base;
}

function wordsOf(text: string): string[] {
  return text.replace(/([a-z])(?=[A-Z])/g, '$1 ').replace(/[A-Z]/g, letter => letter.toLowerCase())
    .split(/[^\p{Alphabetic}\p{N}]+/u).filter(word => word && !SKIP.has(word)).map(stem);
}

const GROUPS = SAME.map(group => group.split(' ').map(stem));

/** The entries that match, best first. Entries that score the same keep their order. */
export function rank<T extends Entry>(entries: T[], search: string): T[] {
  const asked = [...new Set(wordsOf(search))];
  if (!asked.length || !entries.length) return [];
  const read = entries.map(entry => ({ entry, name: [entry.id, ...entry.keywords].flatMap(wordsOf), text: wordsOf(entry.description) }));
  // In how many entries every word is.
  const spread = new Map<string, number>();
  for (const { name, text } of read) for (const word of new Set([...name, ...text])) spread.set(word, (spread.get(word) ?? 0) + 1);
  const usual = Math.max(1, read.reduce((sum, { text }) => sum + text.length, 0) / entries.length);
  // Every asked word with the ones that mean the same.
  const meant = asked.map(word => new Map([
    ...GROUPS.filter(group => group.includes(word)).flat().map(same => [same, MEANS] as const), [word, 1] as const,
  ]));
  const count = (list: string[], word: string) => list.filter(other => other === word).length;
  return read.map(({ entry, name, text }) => {
    const long = 0.4 + 0.6 * text.length / usual;
    const score = meant.reduce((sum, options) => sum + Math.max(0, ...[...options].map(([word, weight]) => {
      const among = spread.get(word);
      if (!among) return 0;
      const times = NAME * count(name, word) + count(text, word) / long;
      const rare = Math.log(1 + (entries.length - among + 0.5) / (among + 0.5));
      return weight * rare * times * 2.2 / (times + 1.2);
    })), 0);
    return { entry, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).map(({ entry }) => entry);
}
