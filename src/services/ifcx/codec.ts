/**
 * Bouwstenen voor de IFCX-vorm van een Calc-project.
 *
 * Eén veldbeschrijving levert drie dingen: de definitie in het gedeelde
 * IFCX-schema, het schrijven en het lezen. Zo kunnen schema, schrijver en
 * lezer niet uit elkaar lopen. De velden staan in `calcSchema.ts`.
 *
 * IFCX kent geen `null` als waarde (op een attribuut betekent `null`
 * "verwijderd") en geen vrije sleutels in een object. Een leeg veld wordt
 * daarom weggelaten, en een `Record` wordt een lijst van `{ sleutel, waarde }`.
 */

/** Beschrijving van een waarde, zoals `IfcxValueDescription` in de IFC5-ontwikkeling van buildingSMART. */
export interface ValueDescription {
  dataType: 'Real' | 'Boolean' | 'Integer' | 'String' | 'DateTime' | 'Enum' | 'Array' | 'Object' | 'Reference';
  optional?: true;
  enumRestrictions?: { options: string[] };
  arrayRestrictions?: { value: ValueDescription };
  objectRestrictions?: { values: Record<string, ValueDescription> };
}

/** Wat een verwijzing kan aanwijzen. */
export type RefKind = 'item' | 'sheet' | 'pdf' | 'model';

/** Vertaalt tussen de id's in Calc en de paden in het bestand. */
export interface Refs {
  toPath(kind: RefKind, id: string): string;
  toId(kind: RefKind, path: string): string;
  /** Velden die in het project staan maar niet in het schema (alleen voor controle). */
  unmapped?: Set<string>;
}

export interface Codec<T> {
  description: ValueDescription;
  write(value: T, refs: Refs): unknown;
  /** `undefined` = de waarde ontbreekt of is niet bruikbaar. */
  read(raw: unknown, refs: Refs): T | undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const primitive = <T>(dataType: ValueDescription['dataType'], ok: (v: unknown) => boolean, convert = (v: unknown) => v): Codec<T> => ({
  description: { dataType },
  // Een getal dat geen getal is (NaN, oneindig) of een verkeerd type gaat niet mee.
  write: (v) => { const value = convert(v); return ok(value) ? value : undefined; },
  read: (raw) => (ok(raw) ? (raw as T) : undefined),
});

const isText = (v: unknown) => typeof v === 'string';
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Via MCP of uit een ouder bestand komt soms `"12"` voor een getal of `12` voor een code: zelfde waarde, ander type. */
const asText = (v: unknown) => (isNumber(v) ? String(v) : v);
const asNumber = (v: unknown) => (isText(v) && (v as string).trim() !== '' ? Number(v) : v);

export const text = primitive<string>('String', isText, asText);
export const dateTime = primitive<string>('DateTime', isText);
export const real = primitive<number>('Real', isNumber, asNumber);
export const integer = primitive<number>('Integer', isNumber, asNumber);
export const flag = primitive<boolean>('Boolean', (v) => typeof v === 'boolean');
/** Tekst waarvan Calc het type nauwer kent (bijvoorbeeld een eenheid). */
export const textAs = <T extends string>() => text as unknown as Codec<T>;
/** Vrije inhoud van een ander programma: het schema zegt alleen dat het een object is. */
export const anything = primitive<unknown>('Object', (v) => !!v && typeof v === 'object');

/** Vaste keuzelijst; `names` vertaalt de waarde in Calc naar de naam in het schema. */
export function choice<T extends string>(names: Record<T, string>): Codec<T> {
  const back = new Map(Object.entries<string>(names).map(([native, name]) => [name, native as T]));
  return {
    description: { dataType: 'Enum', enumRestrictions: { options: [...back.keys()] } },
    // Een programma dat de naam uit het schema gebruikt (`material`) bedoelt dezelfde keuze.
    write: (v) => (Object.prototype.hasOwnProperty.call(names, v) ? names[v] : back.has(v) ? v : undefined),
    read: (raw) => (typeof raw === 'string' ? back.get(raw) : undefined),
  };
}
/** Keuzelijst waarvan de namen in Calc en in het schema gelijk zijn. */
export const choiceOf = <T extends string>(...names: T[]) =>
  choice<T>(Object.fromEntries(names.map((n) => [n, n])) as unknown as Record<T, string>);

export const reference = (kind: RefKind): Codec<string> => ({
  description: { dataType: 'Reference' },
  write: (v, refs) => (isText(v) ? refs.toPath(kind, v) : undefined),
  read: (raw, refs) => (isText(raw) ? refs.toId(kind, raw as string) : undefined),
});

export function list<T>(entry: Codec<T>): Codec<T[]> {
  const present = <V>(v: V | undefined): v is V => v !== undefined;
  return {
    description: { dataType: 'Array', arrayRestrictions: { value: entry.description } },
    write: (v, refs) => (Array.isArray(v) ? v.map((e) => entry.write(e, refs)).filter(present) : undefined),
    read: (raw, refs) => (Array.isArray(raw) ? raw.map((e) => entry.read(e, refs)).filter(present) : undefined),
  };
}

/** Eén veld van een object. `V` is het type van het veld in Calc. */
export interface Field<V> {
  name: string;
  codec: Codec<NonNullable<V>>;
  /**
   * `required`: altijd geschreven; `nullable`: leeg = null; `optional`: leeg = het veld ontbreekt;
   * `defaulted`: ontbreekt in het bestand als het de standaardwaarde heeft.
   */
  mode: 'required' | 'nullable' | 'optional' | 'defaulted';
  fallback?: V;
}
export type FieldsOf<T, K extends keyof T = keyof T> = { [P in K]-?: Field<T[P]> };

/** Verplicht veld; `fallback` geldt voor een ouder of vreemd bestand waarin het ontbreekt. */
export const required = <V>(name: string, codec: Codec<V>, fallback: V): Field<V> =>
  ({ name, codec: codec as unknown as Codec<NonNullable<V>>, mode: 'required', fallback });
/** Veld dat Calc altijd heeft, maar dat een andere tool niet hoeft te schrijven. */
export const defaulted = <V>(name: string, codec: Codec<V>, fallback: V): Field<V> =>
  ({ name, codec: codec as unknown as Codec<NonNullable<V>>, mode: 'defaulted', fallback });
export const nullable = <V>(name: string, codec: Codec<V>): Field<V | null> => ({ name, codec: codec as Codec<NonNullable<V | null>>, mode: 'nullable' });
export const optional = <V>(name: string, codec: Codec<V>) => ({ name, codec, mode: 'optional' }) as unknown as Field<V | undefined> & Field<V | null | undefined>;

type AnyField = Field<unknown>;
const entries = (fields: object) => Object.entries(fields) as [string, AnyField][];

function describeFields(fields: object): Record<string, ValueDescription> {
  return Object.fromEntries(entries(fields).map(([, f]) =>
    [f.name, f.mode === 'required' ? f.codec.description : { ...f.codec.description, optional: true as const }]));
}

function writeFields(source: Record<string, unknown>, fields: object, refs: Refs): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, f] of entries(fields)) {
    const value = source[key];
    let written = value === null || value === undefined ? undefined : f.codec.write(value, refs);
    if (written === undefined && f.mode === 'required') written = f.codec.write(f.fallback as NonNullable<unknown>, refs);
    if (f.mode === 'defaulted' && JSON.stringify(value) === JSON.stringify(f.fallback)) continue;
    if (written !== undefined) out[f.name] = written;
  }
  return out;
}

function readFields(raw: Record<string, unknown>, fields: object, refs: Refs): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, f] of entries(fields)) {
    const value = f.codec.read(raw[f.name], refs);
    if (value !== undefined) out[key] = value;
    else if (f.mode === 'required' || f.mode === 'defaulted') out[key] = structuredClone(f.fallback);
    else if (f.mode === 'nullable') out[key] = null;
  }
  return out;
}

/** Meld velden die geen plek in het schema hebben: die gaan bij het schrijven verloren. */
export function noteUnmapped(source: object, known: Iterable<string>, where: string, refs: Refs): void {
  if (!refs.unmapped) return;
  const names = new Set(known);
  for (const [key, value] of Object.entries(source)) if (value !== undefined && !names.has(key)) refs.unmapped.add(`${where}.${key}`);
}

/**
 * Object waarvan élk veld van `T` beschreven moet zijn; vergeet je er een, dan compileert het niet.
 * `elsewhere`: velden die in een andere knoop staan.
 */
export function object<T extends object>(where: string, fields: FieldsOf<T>, elsewhere: string[] = []): Codec<T> {
  return {
    description: { dataType: 'Object', objectRestrictions: { values: describeFields(fields) } },
    write: (v, refs) => {
      if (!isRecord(v)) return undefined;
      noteUnmapped(v, [...Object.keys(fields), ...elsewhere], where, refs);
      return writeFields(v, fields, refs);
    },
    read: (raw, refs) => (isRecord(raw) ? (readFields(raw, fields, refs) as T) : undefined),
  };
}

/** `Record` als lijst van `{ [keyName]: sleutel, [valueName]: waarde }`. */
export function dictionary<V>(keyName: string, valueName: string, value: Codec<V>): Codec<Record<string, V>> {
  return {
    description: { dataType: 'Array', arrayRestrictions: { value: { dataType: 'Object', objectRestrictions: { values: {
      [keyName]: { dataType: 'String' }, [valueName]: value.description,
    } } } } },
    write: (v, refs) => Object.entries(v).flatMap(([key, entry]) => {
      const written = entry === null || entry === undefined ? undefined : value.write(entry, refs);
      return written === undefined ? [] : [{ [keyName]: key, [valueName]: written }];
    }),
    read: (raw, refs) => {
      if (!Array.isArray(raw)) return undefined;
      const pairs: [string, V][] = [];
      for (const e of raw) {
        if (!isRecord(e) || typeof e[keyName] !== 'string') continue;
        const entry = value.read(e[valueName], refs);
        if (entry !== undefined) pairs.push([e[keyName], entry]);
      }
      // fromEntries zet ook een sleutel als `__proto__` gewoon als eigen veld.
      return Object.fromEntries(pairs);
    },
  };
}

/** Zoals `dictionary`, maar de velden van de waarde staan naast de sleutel. */
export function objectDictionary<V extends object>(keyName: string, where: string, fields: FieldsOf<V>): Codec<Record<string, V>> {
  return {
    description: { dataType: 'Array', arrayRestrictions: { value: { dataType: 'Object', objectRestrictions: { values: {
      [keyName]: { dataType: 'String' }, ...describeFields(fields),
    } } } } },
    write: (v, refs) => Object.entries(v).filter(([, e]) => isRecord(e)).map(([key, entry]) => {
      noteUnmapped(entry, Object.keys(fields), where, refs);
      return { [keyName]: key, ...writeFields(entry as Record<string, unknown>, fields, refs) };
    }),
    read: (raw, refs) => (Array.isArray(raw)
      ? Object.fromEntries(raw.filter((e) => isRecord(e) && typeof e[keyName] === 'string').map((e) => [e[keyName], readFields(e, fields, refs) as V]))
      : undefined),
  };
}

/** Een attribuut op een knoop: een groep velden van één Calc-object. */
export interface Attribute<T, K extends keyof T> {
  key: string;
  fields: FieldsOf<T, K>;
  description: ValueDescription;
  /** Zet het attribuut op de knoop; laat het weg als er niets in staat. */
  write(source: T, attributes: Record<string, unknown>, refs: Refs): void;
  read(attributes: Record<string, unknown>, refs: Refs): Pick<T, K>;
}

export function attribute<T extends object>() {
  return <K extends keyof T>(key: string, fields: FieldsOf<T, K>): Attribute<T, K> => ({
    key,
    fields,
    description: { dataType: 'Object', objectRestrictions: { values: describeFields(fields) } },
    write(source, attributes, refs) {
      const written = writeFields(source as Record<string, unknown>, fields, refs);
      if (Object.keys(written).length > 0) attributes[key] = written;
    },
    read: (attributes, refs) => readFields(isRecord(attributes[key]) ? attributes[key] : {}, fields, refs) as Pick<T, K>,
  });
}

/** Een attribuut waarvan de hele waarde uit één veld van `T` komt (een lijst of een eigen object). */
export function whole<T extends object>() {
  return <K extends keyof T>(key: string, property: K, codec: Codec<NonNullable<T[K]>>): Attribute<T, K> => ({
    key,
    fields: { [property]: { name: key, codec, mode: 'optional' } } as unknown as FieldsOf<T, K>,
    description: codec.description,
    write(source, attributes, refs) {
      const value = source[property];
      const written = value === null || value === undefined ? undefined : codec.write(value as NonNullable<T[K]>, refs);
      if (written !== undefined) attributes[key] = written;
    },
    read(attributes, refs) {
      const value = codec.read(attributes[key], refs);
      return (value === undefined ? {} : { [property]: value }) as Pick<T, K>;
    },
  });
}
