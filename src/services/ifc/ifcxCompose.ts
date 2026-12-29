/**
 * IfcX lezen in beide vormen (#136).
 *
 * - IFC5 (ifcx_alpha zoals buildingSMART en ifc-lite die gebruiken): platte knopen,
 *   `children` als `{ naam: pad }`, het IFC-type in `bsi::ifc::class.code`, `inherits`
 *   als `{ naam: pad }` (erft attributen van een andere knoop).
 * - Oudere Calc-exports: geneste knopen in `children` en het type in `inherits: ['IfcX']`.
 *
 * {@link composeIfcx} zet beide om naar één geneste boom, zodat de lezers maar één vorm
 * hoeven te kennen. Knopen met hetzelfde pad worden samengevoegd (latere wint, `null`
 * verwijdert), zoals IFC5-lagen dat doen.
 */

import { uiText } from '@/i18n/uiText';

export type IfcxAttrs = Record<string, unknown>;

export interface ComposedIfcxNode {
  path?: string;
  inherits?: unknown;
  attributes?: IfcxAttrs;
  children?: Record<string, ComposedIfcxNode>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const sizeOf = (v: unknown): number => (v && typeof v === 'object' ? Object.keys(v).length : 0);

/** IFC-klasse van een knoop: `bsi::ifc::class.code`, of de oude `inherits: ['IfcX']`. */
export function ifcxClassOf(node: unknown): string | null {
  if (!isObject(node)) return null;
  const cls = isObject(node.attributes) ? node.attributes['bsi::ifc::class'] : undefined;
  if (isObject(cls) && typeof cls.code === 'string' && cls.code) return cls.code;
  if (Array.isArray(node.inherits)) {
    const t = node.inherits.find((x) => typeof x === 'string' && /^Ifc/.test(x));
    if (typeof t === 'string') return t;
  }
  return null;
}

/** Platte IFC5-data: een kind als pad, of het type in `bsi::ifc::class`. */
export function isIfc5Flat(data: unknown): boolean {
  return Array.isArray(data) && data.some((node) => isObject(node) && (
    (isObject(node.children) && Object.values(node.children).some((c) => typeof c === 'string'))
    || (isObject(node.attributes) && isObject(node.attributes['bsi::ifc::class']))
  ));
}

interface Layered { path: string; attributes: IfcxAttrs; children: Record<string, unknown>; inherits: Record<string, string>; legacyInherits?: unknown[] }

/** De knopen verwijzen zo vaak naar elkaar dat de boom veel groter wordt dan het bestand. */
export class IfcxTooComplexError extends Error {
  constructor() {
    super(uiText('files.ifcxTooComplex', 'This IFCX file is too complex to open: its parts refer to each other too many times.'));
    this.name = 'IfcxTooComplexError';
  }
}

/** Ruim genoeg voor een groot model met gedeelde typen; het telt mee met de grootte van het bestand. */
const MIN_WORK = 20_000_000, WORK_PER_PART = 100, NODE_WORK = 40;

/** Aantal knopen in een geneste knoop (oude vorm), die zelf inbegrepen. */
function nestedCount(node: Record<string, unknown>, known: Map<object, number>): number {
  const before = known.get(node);
  if (before !== undefined) return before;
  let count = 0;
  const open: unknown[] = [node];
  while (open.length > 0) {
    const next = open.pop();
    count++;
    if (isObject(next) && isObject(next.children)) for (const child of Object.values(next.children)) open.push(child);
  }
  known.set(node, count);
  return count;
}

/**
 * Maak van `data` een geneste boom. Geneste kinderen (oude vorm) blijven staan; kinderen
 * die als pad zijn opgegeven worden opgezocht. Wortels zijn de knopen waar geen andere
 * knoop als kind naar verwijst, in de volgorde van het bestand.
 *
 * Een knoop mag op meer plekken staan en wordt dan elke keer uitgeschreven. Stapelt dat zich op,
 * dan stopt het met een {@link IfcxTooComplexError} in plaats van het programma vast te zetten.
 */
export function composeIfcx(data: unknown): ComposedIfcxNode[] {
  const list = Array.isArray(data) ? data.filter(isObject) : [];
  const byPath = new Map<string, Layered>();
  const order: string[] = [];
  const referenced = new Set<string>();
  const nested = new Map<object, number>();
  let parts = 0;

  for (const node of list) {
    parts += 1 + sizeOf(node.attributes) + sizeOf(node.children) + sizeOf(node.inherits);
    if (isObject(node.children)) for (const child of Object.values(node.children)) if (isObject(child)) parts += nestedCount(child, nested);
    if (typeof node.path !== 'string' || !node.path) continue;
    let layer = byPath.get(node.path);
    if (!layer) {
      layer = { path: node.path, attributes: {}, children: {}, inherits: {} };
      byPath.set(node.path, layer);
      order.push(node.path);
    }
    if (isObject(node.attributes)) Object.assign(layer.attributes, node.attributes);
    if (isObject(node.children)) {
      Object.assign(layer.children, node.children);
      for (const ref of Object.values(node.children)) if (typeof ref === 'string') referenced.add(ref);
    }
    if (Array.isArray(node.inherits)) layer.legacyInherits = node.inherits;
    else if (isObject(node.inherits)) {
      for (const [key, ref] of Object.entries(node.inherits)) {
        if (typeof ref === 'string') layer.inherits[key] = ref;
        else if (ref === null) delete layer.inherits[key];
      }
    }
  }

  // Knopen zonder pad kunnen niet samengevoegd of opgezocht worden; die gaan ongewijzigd door.
  const passthrough = (node: Record<string, unknown>) => typeof node.path !== 'string' || !node.path;

  let work = Math.max(MIN_WORK, parts * WORK_PER_PART);
  const spend = (amount: number) => { if ((work -= amount) < 0) throw new IfcxTooComplexError(); };

  // `above` zijn de knopen waar we nu onder zitten: een kring stopt daar. Zonder kring is de uitkomst
  // overal dezelfde en wordt die onthouden, zodat een gedeeld type maar één keer uitgezocht wordt.
  const resolved = new Map<string, IfcxAttrs>();
  let circles = 0;
  const resolveAttrs = (path: string, above: Set<string>): IfcxAttrs => {
    const known = resolved.get(path);
    if (known) return known;
    const layer = byPath.get(path);
    spend(NODE_WORK);
    if (!layer) return {};
    if (above.has(path)) { circles++; return {}; }
    const circlesBefore = circles;
    above.add(path);
    const attrs: IfcxAttrs = {};
    for (const ref of Object.values(layer.inherits)) {
      const inherited = resolveAttrs(ref, above);
      spend(1 + sizeOf(inherited));
      Object.assign(attrs, inherited);
    }
    const own = Object.entries(layer.attributes);
    spend(own.length);
    for (const [key, value] of own) {
      if (value === null) delete attrs[key];
      else attrs[key] = value;
    }
    above.delete(path);
    if (circles === circlesBefore) resolved.set(path, attrs);
    return attrs;
  };

  const build = (path: string, ancestors: Set<string>): ComposedIfcxNode => {
    const layer = byPath.get(path)!;
    const refs = Object.entries(layer.children);
    spend(NODE_WORK + refs.length);
    const attributes = resolveAttrs(path, new Set());
    spend(sizeOf(attributes));
    const node: ComposedIfcxNode = { path, attributes: { ...attributes } };
    if (layer.legacyInherits) node.inherits = layer.legacyInherits;
    ancestors.add(path);
    const children: Record<string, ComposedIfcxNode> = {};
    for (const [key, child] of refs) {
      if (typeof child === 'string') {
        if (byPath.has(child) && !ancestors.has(child)) children[key] = build(child, ancestors);
      } else if (isObject(child)) {
        spend(NODE_WORK * nestedCount(child, nested));
        children[key] = child as ComposedIfcxNode;
      }
    }
    ancestors.delete(path);
    if (Object.keys(children).length > 0) node.children = children;
    return node;
  };

  const roots: ComposedIfcxNode[] = [];
  for (const node of list) if (passthrough(node)) roots.push(node as ComposedIfcxNode);
  for (const path of order) if (!referenced.has(path)) roots.push(build(path, new Set()));
  return roots;
}
