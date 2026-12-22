/**
 * Wat staat er in `before` en niet (of anders) in `after`? Dezelfde controle als
 * `scripts/check_ifcx_lossless.py` uit de Blueprint: elk cijfer telt, wat erbij komt mag.
 */
type Json = Record<string, unknown>;
const SECTIONS = ['children', 'inherits', 'attributes'];
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** Getallen als tekst: `JSON.parse` maakt van 9007199254740993123 een ander getal. */
const parse = (text: string): Json => JSON.parse(text.replace(/^\uFEFF/, '')
  .replace(/"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*/g, (token) => (token[0] === '"' ? token : `"#${token}"`)));

function compose(nodes: Json[]): Json {
  const out: Json = {};
  for (const node of nodes.filter(isObject)) {
    const into = (out[String(node.path)] ??= {}) as Json;
    for (const [key, value] of Object.entries(node)) {
      into[key] = SECTIONS.includes(key) && isObject(value) ? { ...(into[key] as Json | undefined), ...value } : value;
    }
  }
  return out;
}

function missing(before: unknown, after: unknown, place = ''): string[] {
  if (isObject(before) && isObject(after)) {
    return Object.entries(before).flatMap(([key, value]) => (key in after ? missing(value, after[key], `${place}/${key}`) : [`${place}/${key}: gone`]));
  }
  const [a, b] = [canonical(before), canonical(after)];
  return a === b ? [] : [`${place}: ${a.slice(0, 80)} became ${b.slice(0, 80)}`];
}
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => (isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? 'undefined';

export function lost(beforeText: string, afterText: string): string[] {
  const [before, after] = [parse(beforeText), parse(afterText)];
  const rest = ({ data: _data, imports: _imports, header: _header, ...other }: Json) => other;
  const { timestamp: _time, ...header } = (before.header ?? {}) as Json;
  const left = ((after.imports ?? []) as unknown[]).map(canonical);
  const imports = ((before.imports ?? []) as unknown[]).map(canonical).filter((entry) => {
    const at = left.indexOf(entry);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  }).map((entry) => `/imports: ${entry} gone`);
  return [...missing(rest(before), rest(after)), ...missing(header, after.header, '/header'), ...imports,
    ...missing(compose((before.data ?? []) as Json[]), compose((after.data ?? []) as Json[]), '/data')];
}
