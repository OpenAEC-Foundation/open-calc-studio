/**
 * JSON lezen met behoud van de tekst. `JSON.parse` rondt lange getallen af en gooit de opmaak
 * weg; voor opslaan zonder verlies (#235) moet elk deel dat niet verandert zijn eigen tekst houden.
 */

export interface RawMember { key: string; /** Begin van de sleutel, met aanhalingsteken. */ from: number; value: RawValue }
export type RawValue =
  | { kind: 'object'; from: number; to: number; members: RawMember[] }
  | { kind: 'array'; from: number; to: number; items: RawValue[] }
  | { kind: 'plain'; from: number; to: number };

const isSpace = (c: number) => c === 32 || c === 10 || c === 13 || c === 9;

/** Leest `text`, dat geldige JSON moet zijn (vooraf met `JSON.parse` gecontroleerd). */
export function parseRaw(text: string): RawValue {
  let at = 0;
  const space = () => { while (isSpace(text.charCodeAt(at))) at++; };
  const string = () => {
    // Van aanhalingsteken naar aanhalingsteken: een tekening van megabytes gaat zo in één stap.
    for (let end = text.indexOf('"', at + 1); ; end = text.indexOf('"', end + 1)) {
      if (end < 0) throw new SyntaxError('Unterminated string');
      let slashes = 0;
      while (text.charCodeAt(end - 1 - slashes) === 92) slashes++;
      if (slashes % 2 === 0) { at = end + 1; return; }
    }
  };
  const value = (): RawValue => {
    const from = at;
    const first = text[at];
    if (first === '{') {
      const members: RawMember[] = [];
      at++; space();
      while (text[at] !== '}') {
        const start = at;
        string();
        const key = JSON.parse(text.slice(start, at)) as string;
        space(); at++; space();
        members.push({ key, from: start, value: value() });
        space();
        if (text[at] === ',') { at++; space(); }
      }
      return { kind: 'object', from, to: ++at, members };
    }
    if (first === '[') {
      const items: RawValue[] = [];
      at++; space();
      while (text[at] !== ']') {
        items.push(value());
        space();
        if (text[at] === ',') { at++; space(); }
      }
      return { kind: 'array', from, to: ++at, items };
    }
    if (first === '"') string();
    else while (at < text.length && !isSpace(text.charCodeAt(at)) && !',]}'.includes(text[at])) at++;
    return { kind: 'plain', from, to: at };
  };
  space();
  return value();
}

/** Het regeleinde van dit bestand, of leeg als alles op één regel staat. Onthouden: zoeken kost tijd bij een groot bestand. */
let lastText: { text: string; eol: string } | undefined;
export function eolOf(text: string): string {
  if (lastText?.text !== text) {
    const at = text.indexOf('\n');
    lastText = { text, eol: at < 0 ? '' : text[at - 1] === '\r' ? '\r\n' : '\n' };
  }
  return lastText.eol;
}

/** Regeleinde plus de inspringing van de regel waar `at` in staat; leeg als alles op één regel staat. */
export const indentAt = (text: string, at: number): string => {
  const eol = eolOf(text);
  return eol && eol + /^[^\S\n]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1, at))![0];
};

/** Een onderdeel van een lijst of object om te schrijven: het oude deel `from`…`to` met een nieuwe waarde, of iets nieuws. */
export interface Part {
  /** Het oude deel waar dit uit komt; de witruimte eromheen blijft staan. */
  old?: { from: number; to: number };
  key?: string;
  text: string;
}

/**
 * De tekst van een object of lijst met andere onderdelen, in de opmaak die er al was.
 * Een nieuw onderdeel krijgt de inspringing van zijn buren.
 */
export function rebuild(text: string, container: Extract<RawValue, { kind: 'object' | 'array' }>, parts: Part[]): string {
  const [open, close] = container.kind === 'object' ? '{}' : '[]';
  if (parts.length === 0) return open + close;
  const olds = container.kind === 'object'
    ? container.members.map((m) => ({ from: m.from, to: m.value.to }))
    : container.items.map(({ from, to }) => ({ from, to }));
  const lead = new Map<number, string>();
  const trail = new Map<number, string>();
  let after = container.from + 1;
  olds.forEach((old, i) => {
    lead.set(old.from, text.slice(after, old.from));
    const next = i + 1 < olds.length ? text.indexOf(',', old.to) : container.to - 1;
    trail.set(old.from, text.slice(old.to, next));
    after = next + 1;
  });
  const last = olds.length > 0 ? olds[olds.length - 1] : undefined;
  // Zonder buren: één stap dieper dan de regel waar het object begint.
  const here = indentAt(text, container.from);
  const wide = eolOf(text) !== '';
  const space = last ? lead.get(last.from)! : wide ? `${here}  ` : '';
  const end = last ? trail.get(last.from)! : wide ? here : '';
  return open + parts.map((part, i) => {
    const before = part.old ? lead.get(part.old.from)! : space;
    const behind = i === parts.length - 1 ? end : part.old && part.old.from !== last?.from ? trail.get(part.old.from)! : '';
    const key = part.key === undefined ? '' : `${JSON.stringify(part.key)}:${space ? ' ' : ''}`;
    // Nieuwe inhoud over meer regels schuift mee naar de juiste diepte.
    const depth = space.includes('\n') ? space.slice(space.lastIndexOf('\n') + 1) : null;
    const content = part.old ? part.text : depth === null ? part.text : part.text.replace(/\n/g, `\n${depth}`);
    return before + key + content + behind;
  }).join(',') + close;
}
