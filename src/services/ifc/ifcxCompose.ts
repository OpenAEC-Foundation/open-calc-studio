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

export type IfcxAttrs = Record<string, unknown>;

export interface ComposedIfcxNode {
  path?: string;
  inherits?: unknown;
  attributes?: IfcxAttrs;
  children?: Record<string, ComposedIfcxNode>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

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

/**
 * Maak van `data` een geneste boom. Geneste kinderen (oude vorm) blijven staan; kinderen
 * die als pad zijn opgegeven worden opgezocht. Wortels zijn de knopen waar geen andere
 * knoop als kind naar verwijst, in de volgorde van het bestand.
 */
export function composeIfcx(data: unknown): ComposedIfcxNode[] {
  const list = Array.isArray(data) ? data.filter(isObject) : [];
  const byPath = new Map<string, Layered>();
  const order: string[] = [];
  const referenced = new Set<string>();

  for (const node of list) {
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

  const resolveAttrs = (path: string, seen: Set<string>): IfcxAttrs => {
    const layer = byPath.get(path);
    if (!layer || seen.has(path)) return {};
    seen.add(path);
    const attrs: IfcxAttrs = {};
    for (const ref of Object.values(layer.inherits)) Object.assign(attrs, resolveAttrs(ref, new Set(seen)));
    for (const [key, value] of Object.entries(layer.attributes)) {
      if (value === null) delete attrs[key];
      else attrs[key] = value;
    }
    return attrs;
  };

  const build = (path: string, ancestors: Set<string>): ComposedIfcxNode => {
    const layer = byPath.get(path)!;
    const node: ComposedIfcxNode = { path, attributes: resolveAttrs(path, new Set()) };
    if (layer.legacyInherits) node.inherits = layer.legacyInherits;
    const next = new Set(ancestors).add(path);
    const children: Record<string, ComposedIfcxNode> = {};
    for (const [key, child] of Object.entries(layer.children)) {
      if (typeof child === 'string') {
        if (byPath.has(child) && !next.has(child)) children[key] = build(child, next);
      } else if (isObject(child)) {
        children[key] = child as ComposedIfcxNode;
      }
    }
    if (Object.keys(children).length > 0) node.children = children;
    return node;
  };

  const roots: ComposedIfcxNode[] = [];
  for (const node of list) if (passthrough(node)) roots.push(node as ComposedIfcxNode);
  for (const path of order) if (!referenced.has(path)) roots.push(build(path, new Set()));
  return roots;
}
