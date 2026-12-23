import type { IfcxDocument, IfcxNode } from './writeProject';
import { DESCRIPTION_KEY, ITEM_WORK, NAME_KEY, TOTALS_KEY } from './calcSchema';
import { isCalcKey, isCalcNode } from './readProject';
import { WORK_KEY } from './work';
import { eolOf, indentAt, parseRaw, rebuild, type Part, type RawMember, type RawValue } from './rawJson';
import { isNewerSchema, SCHEMA_IMPORT } from './schemaOf';
import { IFCX_SCHEMA_VERSION } from './schemaVersion';

/**
 * Een geopend IFCX-bestand opslaan zonder iets kwijt te raken (#235).
 *
 * Calc kent alleen zijn eigen deel van een bestand. Daarom worden drie dingen vergeleken:
 * - het bestand zoals het geopend is (`opened`, als tekst);
 * - wat Calc daarvan begreep (`known`);
 * - wat Calc nu schrijft (`ours`).
 *
 * Alleen waar `ours` van `known` verschilt, verandert het bestand. De rest houdt zijn eigen
 * tekst: gegevens van andere software, velden van een nieuwere versie en elk cijfer van een getal.
 * Dezelfde afspraak als `crates/openaec-ifcx` in de Blueprint, hier in TypeScript omdat ook de
 * browserversie en de MCP-server zo opslaan.
 */

export interface MergeOptions {
  /**
   * Ook schrijven wat in `known` staat maar in het bestand ontbreekt of er anders uitziet. Nodig
   * als het bestand nog geen Calc-project heeft, of een oudere formaatversie krijgt een nieuwe.
   */
  complete?: 'new' | 'upgrade';
}

type Json = Record<string, unknown>;
type RawObject = Extract<RawValue, { kind: 'object' }>;
type RawArray = Extract<RawValue, { kind: 'array' }>;
const SECTIONS = ['children', 'inherits', 'attributes'];
/** Gedeelde attributen die Calc uit de regel afleidt. Ze horen bij elkaar: verandert er één ding, dan schrijft Calc ze opnieuw. */
const DERIVED = new Set([TOTALS_KEY, 'openaec::quantity', 'openaec::cost::estimateItem']);

const hasOwn = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o: unknown, key: string): unknown => (isObject(o) && hasOwn(o, key) ? o[key] : undefined);

export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a).filter((k) => a[k] !== undefined);
  return keys.length === Object.keys(b).filter((k) => b[k] !== undefined).length && keys.every((k) => hasOwn(b, k) && sameJson(a[k], b[k]));
}

/** De namen waar een onderdeel van een lijst aan te herkennen is, zie `list` en `dictionary` in `codec.ts`. */
const KEY_FIELDS = ['id', 'cell', 'page', 'column', 'group', 'item', 'row', 'key'];
/** Het veld dat elk onderdeel van deze lijsten herkenbaar maakt: overal ingevuld en nergens dubbel. */
function keyField(...lists: unknown[][]): string | undefined {
  return KEY_FIELDS.find((field) => lists.every((entries) => {
    const keys = entries.map((entry) => own(entry, field));
    return keys.every((key) => typeof key === 'string' || typeof key === 'number') && new Set(keys).size === keys.length;
  }));
}

class Merge {
  private readonly eol: string;
  /** Alle paden in het bestand, en die van knopen die in hun geheel weggaan. */
  private paths = new Set<unknown>();
  private gone = new Set<unknown>();
  /** Werken die Calc niet meer schrijft, maar waar een taak nog naar verwijst (#249). */
  private kept = new Set<unknown>();
  constructor(readonly text: string, readonly mode: MergeOptions['complete']) { this.eol = eolOf(text); }

  raw(v: { from: number; to: number }): string { return this.text.slice(v.from, v.to); }
  parse(v: RawValue): unknown { return JSON.parse(this.raw(v)); }
  fresh(v: unknown): string { return this.eol ? JSON.stringify(v, null, 2).replace(/\n/g, this.eol) : JSON.stringify(v); }
  /** Nieuwe inhoud op de plek van iets ouds: met de inspringing van die regel. */
  private replace(theirs: RawValue, v: unknown): string { return this.eol ? this.fresh(v).split(this.eol).join(indentAt(this.text, theirs.from)) : this.fresh(v); }

  /** De laatste met deze sleutel telt, net als bij `JSON.parse`. */
  last(o: RawObject, key: string): RawMember | undefined { return o.members.filter((m) => m.key === key).pop(); }

  value(theirs: RawValue, known: unknown, ours: unknown, all = false): string {
    if (sameJson(known, ours) && !all && this.mode !== 'upgrade') return this.raw(theirs);
    if (theirs.kind === 'object' && isObject(ours)) return this.object(theirs, known, ours, all);
    if (theirs.kind === 'array' && Array.isArray(ours) && Array.isArray(known)) return this.array(theirs, known, ours);
    // Dezelfde waarde, misschien met meer cijfers dan Calc bewaart.
    if (sameJson(this.parse(theirs), ours)) return this.raw(theirs);
    return this.replace(theirs, ours);
  }

  object(theirs: RawObject, known: unknown, ours: Json, all = false): string {
    const parts: Part[] = [];
    for (const member of theirs.members) {
      const old = { from: member.from, to: member.value.to };
      const now = own(ours, member.key);
      const keep = () => parts.push({ old, text: this.raw(old) });
      if (this.last(theirs, member.key) !== member) keep();
      else if (now !== undefined) parts.push({ old, text: this.text.slice(member.from, member.value.from) + this.value(member.value, own(known, member.key), now, all) });
      // Calc kende het en schrijft het niet meer: weggehaald. Nooit gekend: niet van ons.
      else if (own(known, member.key) === undefined) keep();
    }
    for (const [key, now] of Object.entries(ours)) {
      if (now === undefined || this.last(theirs, key)) continue;
      // Een standaardwaarde die het bestand niet noemt, hoeft er niet bij.
      if (this.mode || all || !sameJson(own(known, key), now)) parts.push({ key, text: this.fresh(now) });
    }
    return rebuild(this.text, theirs, parts);
  }

  /** `shared`: een lijst waar ook andere software in schrijft. Een onderdeel is dan alleen van Calc als het precies gelijk is. */
  array(theirs: RawArray, known: unknown[], ours: unknown[], shared = false): string {
    const field = shared ? undefined : keyField(known, ours);
    const same = (a: unknown, b: unknown) => (field ? own(a, field) === own(b, field) : sameJson(a, b));
    const values = theirs.items.map((v) => this.parse(v));
    // Welk element van het bestand is welk element dat Calc las? Calc kan er een hebben overgeslagen.
    const taken = new Set<number>();
    const place = known.map((k, i) => {
      const at = !field && !shared && known.length === values.length ? i : values.findIndex((v, j) => !taken.has(j) && same(v, k));
      if (at >= 0) taken.add(at);
      return at;
    });
    // En welk element dat Calc las is welk element van nu?
    const used = new Set<number>();
    const take = (i: number) => { if (i >= 0) used.add(i); return i; };
    const from: number[] = ours.map((now, j) => (!field && j < known.length && sameJson(known[j], now) ? take(j) : -1));
    ours.forEach((now, j) => { if (from[j] < 0) from[j] = take(known.findIndex((k, i) => !used.has(i) && same(k, now))); });
    if (!field && !shared && known.length === ours.length) ours.forEach((_, j) => { if (from[j] < 0 && !used.has(j)) from[j] = take(j); });

    const parts = ours.map((now, j): Part & { at: number } => {
      const at = from[j] >= 0 ? place[from[j]] : -1;
      if (at < 0) return { at, text: this.fresh(now) };
      return { at, old: theirs.items[at], text: this.value(theirs.items[at], known[from[j]], now) };
    });
    const kept = from.filter((i) => i >= 0);
    if (kept.some((i, n) => n > 0 && i < kept[n - 1])) {
      // De gebruiker gaf de lijst een andere volgorde.
      theirs.items.forEach((item, i) => { if (!taken.has(i)) parts.push({ at: i, old: item, text: this.raw(item) }); });
      return rebuild(this.text, theirs, parts);
    }
    // Anders blijft de volgorde van het bestand, met iets nieuws achter zijn voorganger.
    const written = new Map(parts.filter((part) => part.at >= 0).map((part) => [part.at, part]));
    const behind = new Map<number, Part[]>();
    let anchor = -1;
    for (const part of parts) {
      if (part.at >= 0) anchor = part.at;
      else behind.set(anchor, [...(behind.get(anchor) ?? []), part]);
    }
    return rebuild(this.text, theirs, [...(behind.get(-1) ?? []), ...theirs.items.flatMap((item, i): Part[] => {
      const part = written.get(i) ?? (taken.has(i) ? undefined : { old: item, text: this.raw(item) });
      return [...(part ? [part] : []), ...(behind.get(i) ?? [])];
    })]);
  }

  /**
   * Alle knopen van één pad: een pad mag vaker voorkomen, dan telt de laatste waarde. Zonder `ours`
   * is het object weggehaald: wat andere software erop zette blijft staan, en anders gaat de knoop weg.
   * Per knoop de nieuwe tekst, of `null`.
   */
  node(theirs: RawObject[], known: IfcxNode | undefined, ours: IfcxNode | undefined): (string | null)[] {
    if (ours && !this.mode && sameJson(known, ours)) return theirs.map((node) => this.raw(node));
    const section = (node: RawObject, name: string) => {
      const value = this.last(node, name)?.value;
      return value?.kind === 'object' ? value : undefined;
    };
    /** De laatste knoop waarin deze sleutel staat: alleen die telt. */
    const holder = (name: string, key: string) => theirs.reduce((found, node, i) => (section(node, name)?.members.some((m) => m.key === key) ? i : found), -1);

    const knownAttributes = known?.attributes ?? {};
    const attributes = ours?.attributes ?? {};
    const changed = Object.keys({ ...knownAttributes, ...attributes }).some((key) => !sameJson(own(knownAttributes, key), own(attributes, key)));
    // Kinderen horen bij hun pad, niet bij hun naam: die leidt Calc af van de code.
    const byTarget = (children: Record<string, string> | undefined) => new Map(Object.entries(children ?? {}).map(([name, path]) => [path, name]));
    const [before, now] = [byTarget(known?.children), byTarget(ours?.children)];

    const result: { parts: Map<string, Part[]>; left: boolean }[] = theirs.map((node, i) => {
      const parts = new Map<string, Part[]>();
      let left = node.members.some((m) => m.key !== 'path' && !SECTIONS.includes(m.key));
      for (const name of SECTIONS) {
        const content = section(node, name);
        if (!content) continue;
        const kept: Part[] = [];
        for (const member of content.members) {
          const old = { from: member.from, to: member.value.to };
          const keep = () => { kept.push({ old, text: this.raw(old) }); left = true; };
          const counts = holder(name, member.key) === i && this.last(content, member.key) === member;
          if (name === 'children') {
            const target = this.parse(member.value);
            const [wasNamed, isNamed] = typeof target === 'string' ? [before.get(target), now.get(target)] : [];
            if (isNamed === undefined && !this.kept.has(target) && (wasNamed !== undefined || this.gone.has(target))) continue;
            // De gebruiker gaf de regel een andere code: dan ook een andere naam, als die vrij is.
            if (isNamed !== undefined && wasNamed !== undefined && wasNamed !== isNamed && wasNamed === member.key && !this.taken(content, isNamed)) {
              kept.push({ old, text: `${JSON.stringify(isNamed)}${this.text.slice(this.keyEnd(member), member.value.to)}` });
              left = true;
            } else keep();
          } else if (name === 'attributes') {
            // Een gedeelde lijst (`openaec::links`) kan ook verwijzingen van andere software bevatten.
            const shared = !isCalcKey(member.key) && member.value.kind === 'array';
            const was = own(knownAttributes, member.key) ?? (shared ? [] : undefined);
            const value = own(attributes, member.key) ?? (shared ? [] : undefined);
            if (value !== undefined && counts) {
              const all = DERIVED.has(member.key) && (this.mode === 'new' ? !sameJson(was, value) : changed);
              const written = shared && !sameJson(was, value) ? this.array(member.value as RawArray, was as unknown[], value as unknown[], true) : this.value(member.value, was, value, all);
              if (shared && written === '[]' && was !== value && (was as unknown[]).length > 0) continue;
              kept.push({ old, text: this.text.slice(member.from, member.value.from) + written });
              left = true;
            } else if (value === undefined && was !== undefined) continue;
            else keep();
          } else keep();
        }
        parts.set(name, kept);
      }
      return { parts, left };
    });
    if (!ours) return theirs.map((node, i) => (result[i].left ? this.nodeText(node, result[i].parts) : null));

    // Wat nog nergens staat, komt in de eerste knoop van dit pad.
    const add = (name: string, entries: [string, unknown][]) => {
      if (entries.length === 0) return;
      const at = Math.max(0, theirs.findIndex((node) => section(node, name)));
      const into = result[at].parts;
      into.set(name, [...(into.get(name) ?? []), ...entries.map(([key, v]) => ({ key, text: this.fresh(v) }))]);
    };
    const present = new Set(theirs.flatMap((node) => (section(node, 'children')?.members ?? []).map((m) => this.parse(m.value))));
    const names = new Set(theirs.flatMap((node) => (section(node, 'children')?.members ?? []).map((m) => m.key)));
    add('children', [...now].filter(([path]) => !present.has(path) && (this.mode || !before.has(path) || !this.paths.has(path))).map(([path, name]) => {
      let free = name;
      for (let n = 2; names.has(free); n++) free = `${name}_${n}`;
      names.add(free);
      return [free, path];
    }));
    add('attributes', Object.entries(attributes).filter(([key, v]) => v !== undefined && holder('attributes', key) < 0
      && (this.mode || !sameJson(own(knownAttributes, key), v) || (changed && DERIVED.has(key)))));
    return theirs.map((node, i) => this.nodeText(node, result[i].parts));
  }

  private keyEnd(member: RawMember): number {
    // De sleutel zelf is een tekst zonder kale aanhalingstekens; zoek het eind via de geparste vorm.
    const raw = parseRaw(this.text.slice(member.from, member.value.from).replace(/:\s*$/, ''));
    return member.from + raw.to;
  }
  private taken(content: RawObject, name: string): boolean { return content.members.some((m) => m.key === name); }

  private nodeText(node: RawObject, sections: Map<string, Part[]>): string {
    const parts: Part[] = node.members.map((member) => {
      const old = { from: member.from, to: member.value.to };
      const content = sections.get(member.key);
      if (!content || member.value.kind !== 'object' || this.last(node, member.key) !== member) return { old, text: this.raw(old) };
      return { old, text: this.text.slice(member.from, member.value.from) + rebuild(this.text, member.value, content) };
    });
    for (const [name, content] of sections) {
      if (this.last(node, name)?.value.kind === 'object' || content.length === 0) continue;
      parts.push({ key: name, text: this.fresh(Object.fromEntries(content.map((p) => [p.key!, JSON.parse(p.text)]))) });
    }
    return rebuild(this.text, node, parts);
  }

  /** De werken waar een knoop van andere software naar verwijst, zoals een taak uit de planning. */
  private worksOfOthers(theirs: RawArray): Set<unknown> {
    return new Set(theirs.items.flatMap((node): unknown[] => {
      const attributes = node.kind === 'object' ? this.last(node, 'attributes')?.value : undefined;
      if (attributes?.kind !== 'object' || attributes.members.some((m) => isCalcKey(m.key))) return [];
      const references = this.last(attributes, ITEM_WORK.key)?.value;
      const list = references && this.parse(references);
      return Array.isArray(list) ? list.map((reference) => own(reference, 'work')) : [];
    }));
  }

  data(theirs: RawArray, known: IfcxNode[], ours: IfcxNode[]): string {
    const before = new Map(known.map((n) => [n.path, n]));
    const now = new Map(ours.map((n) => [n.path, n]));
    const pathOf = (v: RawValue) => {
      const path = v.kind === 'object' ? this.last(v, 'path') : undefined;
      return path ? this.parse(path.value) : undefined;
    };
    const paths = theirs.items.map(pathOf);
    const groups = new Map<string, number[]>();
    paths.forEach((path, i) => { if (typeof path === 'string' && (before.has(path) || now.has(path))) groups.set(path, [...(groups.get(path) ?? []), i]); });
    this.paths = new Set(paths);
    const used = this.worksOfOthers(theirs);
    const texts = new Map<number, string | null>();
    // Eerst wat weggaat: een verwijzing naar een knoop die er niet meer is, gaat dan ook weg.
    for (const removed of [true, false]) for (const [path, places] of groups) {
      const [was, is] = [before.get(path), now.get(path)];
      if (!is !== removed) continue;
      // Een object uit een model is van iedereen: Calc zet het erbij, maar verandert of wist het niet.
      if ((!was && !isCalcNode(is)) || (!is && !isCalcNode(was) && !(WORK_KEY in was!.attributes))) continue;
      if (!is && !isCalcNode(was) && used.has(path)) { this.kept.add(path); continue; }
      const written = this.node(places.map((i) => theirs.items[i] as RawObject), was, is);
      places.forEach((i, n) => texts.set(i, written[n]));
      if (written.every((text) => text === null)) this.gone.add(path);
    }
    // Een nieuwe knoop komt achter de knoop die er in Calc voor staat.
    const behind = new Map<number, IfcxNode[]>();
    let anchor = -1;
    for (const node of ours) {
      const places = groups.get(node.path);
      if (places) { anchor = places[places.length - 1]; continue; }
      const at = anchor < 0 ? theirs.items.length - 1 : anchor;
      behind.set(at, [...(behind.get(at) ?? []), node]);
    }
    const added = (i: number): Part[] => (behind.get(i) ?? []).map((node) => ({ text: this.fresh(node) }));
    const parts = [...(theirs.items.length === 0 ? added(-1) : []), ...theirs.items.flatMap((item, i): Part[] => {
      const text = texts.has(i) ? texts.get(i)! : this.raw(item);
      return [...(text === null ? [] : [{ old: { from: item.from, to: item.to }, text }]), ...added(i)];
    })];
    return rebuild(this.text, theirs, parts);
  }

  /** De verwijzing naar het gedeelde schema gaat mee omhoog, andere verwijzingen blijven staan. */
  imports(theirs: RawArray, ours: IfcxDocument['imports']): string {
    const version = (uri: unknown) => (typeof uri === 'string' ? SCHEMA_IMPORT.exec(uri)?.[1] : undefined);
    const [mine] = ours;
    let found = false;
    const parts: Part[] = theirs.items.map((item) => {
      const uri = item.kind === 'object' ? this.last(item, 'uri') : undefined;
      const theirVersion = uri && version(this.parse(uri.value));
      if (!theirVersion) return { old: item, text: this.raw(item) };
      found = true;
      const text = isNewerSchema(version(mine.uri)!, theirVersion)
        ? this.text.slice(item.from, uri!.value.from) + JSON.stringify(mine.uri) + this.text.slice(uri!.value.to, item.to) : this.raw(item);
      return { old: item, text };
    });
    if (!found) parts.push({ text: this.fresh(mine) });
    return rebuild(this.text, theirs, parts);
  }

  header(theirs: RawObject, known: IfcxDocument['header'], ours: IfcxDocument['header']): string {
    const schema = this.last(theirs, 'openaecSchema');
    const version = schema && this.parse(schema.value);
    // Een bestand met een nieuwer schema houdt dat: wat erin staat hoort daarbij.
    const openaecSchema = typeof version === 'string' && isNewerSchema(IFCX_SCHEMA_VERSION, version) ? IFCX_SCHEMA_VERSION : version;
    return this.object(theirs, { ...known, timestamp: undefined, openaecSchema: version }, { ...ours, openaecSchema } as Json);
  }
}

/** De tekst van het bestand om op te slaan: `opened` met wat er sinds het openen is veranderd. */
export function mergeIfcx(opened: string, known: IfcxDocument, ours: IfcxDocument, options: MergeOptions = {}): string {
  const mark = opened.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = opened.slice(mark.length);
  const file = parseRaw(text);
  if (file.kind !== 'object') throw new SyntaxError('Not an IFCX file');
  const merge = new Merge(text, options.complete);
  const parts: Part[] = file.members.map((member) => {
    const old = { from: member.from, to: member.value.to };
    const { value } = member;
    if (merge.last(file, member.key) !== member) return { old, text: merge.raw(old) };
    const written = member.key === 'data' && value.kind === 'array' ? merge.data(value, known.data, ours.data)
      : member.key === 'imports' && value.kind === 'array' ? merge.imports(value, ours.imports)
        : member.key === 'header' && value.kind === 'object' ? merge.header(value, known.header, ours.header)
          : merge.raw(value);
    return { old, text: text.slice(member.from, value.from) + written };
  });
  for (const [key, value] of Object.entries(ours)) if (!merge.last(file, key)) parts.push({ key, text: merge.fresh(value) });
  const end = text.slice(file.to);
  return mark + text.slice(0, file.from) + rebuild(text, file, parts) + end;
}

/** Wat Calc teruglest, en dus moet kloppen. De rest leidt Calc af of is van iedereen. */
const isRead = (key: string): boolean => (isCalcKey(key) && key !== TOTALS_KEY) || key === NAME_KEY || key === DESCRIPTION_KEY || key === ITEM_WORK.key;
/** Uitkomsten die Calc voor andere tools bij zijn eigen velden zet. */
const RESULTS = new Set(['unitPrice', 'sumOfUnitPrices', 'result']);

/**
 * Klopt het geschreven bestand (`written`, zoals Calc het teruglest) met de begroting in de tool?
 * Wat de gebruiker veranderde moet erin staan. Wat sinds het openen gelijk bleef mag ook nog zijn
 * zoals het in het bestand stond (`opened`): Calc kan dat bij het openen hebben aangevuld of weggelaten.
 */
export function isWrittenRight(written: IfcxDocument, ours: IfcxDocument, known?: IfcxDocument, opened?: IfcxDocument): boolean {
  const nodes = (doc: IfcxDocument | undefined) => doc && Object.fromEntries(doc.data.filter((node) => isCalcNode(node)).map((node) => [node.path, {
    attributes: Object.fromEntries(Object.entries(node.attributes).filter(([key]) => isRead(key))),
    children: Object.fromEntries(Object.values(node.children ?? {}).map((path) => [path, true])),
  }]));
  // Een kind dat geen knoop van Calc is (een gedeeld werk, een object uit een model) telt hier niet mee.
  const calc = new Set([written, ours].flatMap((doc) => doc.data.filter((node) => isCalcNode(node)).map((node) => node.path)));
  const clean = (tree: ReturnType<typeof nodes>) => tree && Object.fromEntries(Object.entries(tree).map(([path, node]) => [path,
    { ...node, children: Object.fromEntries(Object.entries(node.children).filter(([child]) => calc.has(child))) }]));
  return agrees(clean(nodes(written)), clean(nodes(ours)), clean(nodes(known)), clean(nodes(opened)));
}

function agrees(written: unknown, ours: unknown, known: unknown, opened: unknown): boolean {
  if (sameJson(written, ours)) return true;
  const untouched = sameJson(ours, known);
  if (untouched && opened !== undefined && sameJson(written, opened)) return true;
  if (isObject(written) && isObject(ours)) {
    return Object.keys({ ...written, ...ours }).every((key) => RESULTS.has(key)
      || agrees(own(written, key), own(ours, key), own(known, key), own(opened, key)));
  }
  if (!Array.isArray(written) || !Array.isArray(ours)) return untouched && written === undefined && opened === undefined && known !== undefined;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const [before, file] = [list(known), list(opened)];
  const field = keyField(written, ours);
  if (!field) {
    let at = 0;
    for (const [i, now] of ours.entries()) {
      while (at < written.length && !agrees(written[at], now, before[i], file[i])) {
        if (!file.some((v) => sameJson(v, written[at]))) return false;
        at++;
      }
      if (at++ >= written.length) return false;
    }
    return written.slice(at).every((v) => file.some((other) => sameJson(v, other)));
  }
  const find = (entries: unknown[], key: unknown) => entries.find((v) => own(v, field) === key);
  const keys = (entries: unknown[], among: unknown[]) => entries.map((v) => own(v, field)).filter((key) => find(among, key) !== undefined);
  return ours.every((now) => { const key = own(now, field); return agrees(find(written, key), now, find(before, key), find(file, key)); })
    // Meer dan in de tool: alleen wat Calc bij het openen niet overnam.
    && written.every((v) => { const key = own(v, field); return find(ours, key) !== undefined || (find(before, key) === undefined && find(file, key) !== undefined); })
    && (sameJson(keys(ours, before), keys(before, ours)) || sameJson(keys(written, ours), keys(ours, written)));
}
