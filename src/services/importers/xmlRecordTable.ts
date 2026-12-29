// Any supplier XML as a table (#203). A price list in an XML format we have no
// reader for (for example a builders' merchant's own article export) still has
// one element that repeats per article. Each repeat becomes a row, its values
// (child elements and attributes) the columns. The user then picks Code,
// Description, Unit and Price in the same column dialog as for Excel/CSV.
import type { TabularData } from './genericTabularImporter';
import { parseXml } from './xmlHelpers';

/** How deep inside one record values are still read as columns. */
const MAX_DEPTH = 3;

interface Group { path: string; records: Element[] }

/** The values of one record: path inside the record to text. */
function recordValues(record: Element): Map<string, string> {
  const values = new Map<string, string>();
  const put = (key: string, value: string) => {
    const v = value.trim();
    if (v !== '' && !values.has(key)) values.set(key, v);
  };
  const walk = (el: Element, prefix: string, depth: number) => {
    const children = Array.from(el.children);
    // A value first, then what its attributes say about it (<Prijs soort="netto">).
    if (children.length === 0 && prefix !== '') put(prefix.replace(/\/$/, ''), el.textContent ?? '');
    for (const attr of Array.from(el.attributes)) {
      if (attr.name === 'xmlns' || attr.name.startsWith('xmlns:')) continue;
      put(`${prefix}@${attr.localName}`, attr.value);
    }
    if (children.length === 0) return;
    if (depth >= MAX_DEPTH) return;
    const counts = new Map<string, number>();
    for (const c of children) counts.set(c.localName, (counts.get(c.localName) ?? 0) + 1);
    const nth = new Map<string, number>();
    for (const child of children) {
      const name = child.localName;
      if ((counts.get(name) ?? 0) === 1) { walk(child, `${prefix}${name}/`, depth + 1); continue; }
      // A repeated container is a list of its own (the articles of a
      // category), not a value of this record. Repeated values (a gross and a
      // net <Prijs>) each get a column.
      if (child.children.length > 0) continue;
      const n = (nth.get(name) ?? 0) + 1;
      nth.set(name, n);
      walk(child, `${prefix}${name}[${n}]/`, depth + 1);
    }
  };
  walk(record, '', 0);
  return values;
}

/** Elements that repeat under one parent, grouped by their path from the root. */
function repeatingGroups(root: Element): Group[] {
  const groups = new Map<string, Element[]>();
  const visit = (el: Element, path: string) => {
    const children = Array.from(el.children);
    const counts = new Map<string, number>();
    for (const c of children) counts.set(c.localName, (counts.get(c.localName) ?? 0) + 1);
    for (const c of children) {
      const childPath = `${path}/${c.localName}`;
      // A record has values of its own: child elements or attributes.
      if ((counts.get(c.localName) ?? 0) >= 2 && (c.children.length > 0 || c.attributes.length > 0)) {
        const list = groups.get(childPath) ?? [];
        list.push(c);
        groups.set(childPath, list);
      }
      visit(c, childPath);
    }
  };
  visit(root, root.localName);
  return Array.from(groups, ([path, records]) => ({ path, records }));
}

/** Short headers: the last part of the path, unless two columns would share it. */
function headersFor(keys: string[]): string[] {
  const last = (k: string) => k.split('/').pop() ?? k;
  const count = new Map<string, number>();
  for (const k of keys) count.set(last(k), (count.get(last(k)) ?? 0) + 1);
  return keys.map(k => ((count.get(last(k)) ?? 0) > 1 ? k : last(k)).replace(/^@/, ''));
}

/** Recognising a file and reading it follow each other directly: parse a large list once. Not kept after that. */
let lastTable: { xml: string; table: Omit<TabularData, 'sourceName'> | null } | undefined;

/**
 * The repeating element of `xml` as a table, or null when the file has no
 * element that repeats with at least two values (then it is not a list).
 * Throws on XML that cannot be parsed.
 */
export function xmlRecordTable(xml: string, sourceName: string): TabularData | null {
  if (lastTable?.xml !== xml) {
    lastTable = { xml, table: readRecordTable(xml) };
    queueMicrotask(() => { lastTable = undefined; });
  }
  return lastTable.table && { ...lastTable.table, sourceName };
}

function readRecordTable(xml: string): Omit<TabularData, 'sourceName'> | null {
  const root = parseXml(xml).documentElement;
  let best: { rows: Map<string, string>[]; keys: string[]; score: number } | null = null;
  for (const group of repeatingGroups(root)) {
    const rows = group.records.map(recordValues);
    // A column counts when at least half of the records have it.
    const seen = new Map<string, number>();
    for (const row of rows) for (const key of row.keys()) seen.set(key, (seen.get(key) ?? 0) + 1);
    const order: string[] = [];
    for (const row of rows) for (const key of row.keys()) if (!order.includes(key)) order.push(key);
    const keys = order.filter(k => (seen.get(k) ?? 0) * 2 >= rows.length);
    if (keys.length < 2) continue;
    const score = rows.length * keys.length;
    if (!best || score > best.score) best = { rows, keys, score };
  }
  if (!best) return null;
  const { rows, keys } = best;
  return { headers: headersFor(keys), rows: rows.map(row => keys.map(k => row.get(k) ?? '')) };
}
