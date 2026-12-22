/**
 * Het eigen bestandsformaat (#244): Calc bewaart een begroting alleen als `.ifcx`.
 *
 * `.ifcCalc` en `.ocs` schreef Calc tot en met 2026.51. Die blijven te openen, maar worden nooit meer
 * geschreven. Dit is de enige plek in de broncode waar die namen staan; `ifcxOnly244.test.ts` bewaakt dat.
 */
export const IFCX_EXTENSION = 'ifcx';

/** Vroegere eigen formaten; `json` is hetzelfde formaat onder een algemene naam. Alleen om te lezen. */
const FORMER = ['ifccalc', 'ocs', 'json'];

/** Extensies (kleine letters, zonder punt) die als begroting opengaan. */
export const OWN_OPEN_EXTENSIONS: readonly string[] = [IFCX_EXTENSION, ...FORMER];
/** Idem voor een openvenster. */
export const OWN_OPEN_FILTER: string[] = [IFCX_EXTENSION, 'ifcCalc', 'ocs'];
/** Idem voor `<input accept>`. */
export const OWN_OPEN_ACCEPT = [IFCX_EXTENSION, 'ifcCalc', 'ocs', 'json'].map((ext) => `.${ext}`).join(',');

/** Eén of meer eigen extensies achteraan; `.ifcCalc.ifcCalc` komt in de praktijk voor. */
const OWN_ENDING = new RegExp(`(\\.(${[IFCX_EXTENSION, 'ifccalc', 'ocs'].join('|')}))+$`, 'i');
/** Extensies van andere programma's die Calc opent. Alleen bekende: "Begroting v1.2" blijft heel (knownbug 63). */
const IMPORT_ENDING = /\.(json|calc|mdb|xtb|xlsx?|csv|rsx|dnc|bc3|onl[vb]|x8[1-7]|xml|xpwe|xc4|cuf|ifc)$/i;

export const isIfcxPath = (path: string): boolean => /\.ifcx$/i.test(path);
export const isOwnFile = (path: string): boolean => OWN_OPEN_EXTENSIONS.includes(path.split('.').pop()?.toLowerCase() ?? '') && path.includes('.');

/** De naam zonder eigen extensie, zoals hij op het tabblad staat. */
export const withoutOwnExtension = (name: string): string => {
  const bare = name.replace(/\.json$/i, '').replace(OWN_ENDING, '');
  return bare || name;
};

/** Voorstel voor Opslaan (als): map en naam van het document, altijd met `.ifcx`. */
export function toIfcxPath(filePath: string | null | undefined, fileName?: string | null): string {
  const strip = (value: string) => value.replace(IMPORT_ENDING, '').replace(OWN_ENDING, '');
  return `${strip(filePath || '') || strip(fileName || '') || 'begroting'}.${IFCX_EXTENSION}`;
}

/** Een gekozen naam met precies één keer `.ifcx`: `a.ifcCalc.ifcx` of alleen `a` is niet goed. */
export const isCleanIfcxPath = (path: string): boolean => isIfcxPath(path) && !OWN_ENDING.test(path.slice(0, -5));
