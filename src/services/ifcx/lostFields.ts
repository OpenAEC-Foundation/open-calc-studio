import type { ProjectFile } from '@/types/costModel';
import { toIfcGlobalId } from '@/services/ifc/ifcHelpers';
import { sameResourceKind } from './calcSchema';

/** Deze zet Calc bij het schrijven zelf goed: de versie en tijd van opslaan, en de plek in de boom. */
const NOT_COMPARED = new Set(['version', 'modifiedAt', 'ifcxSource', 'depth', 'sortOrder']);

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isEmpty = (value: unknown): boolean => value === null || value === undefined || value === ''
  || (typeof value === 'object' && Object.keys(value).length === 0);
const idOf = (value: unknown): unknown => (isObject(value) ? value.id : undefined);

/** Waaraan de gebruiker een regel herkent. */
const nameOf = (value: unknown): string => (isObject(value) ? [value.code, value.description].filter((part) => !isEmpty(part)).join(' ').slice(0, 60) : '');

/** Zelfde betekenis, andere schrijfwijze: dat is geen verlies. */
function sameMeaning(key: string, before: unknown, after: unknown): boolean {
  if (before === after) return true;
  // `"12"` en 12: dezelfde waarde, in het type dat bij het veld hoort.
  if (typeof before === 'string' && typeof after === 'number') return before.trim() !== '' && Number(before) === after;
  if (typeof before === 'number' && typeof after === 'string') return String(before) === after;
  if (key === 'resourceType' || key === 'oldValue' || key === 'newValue') return sameResourceKind(before, after);
  // Een ongeldige GlobalId zegt een ander programma niets en wordt hersteld of vervangen.
  if (key === 'ifcGuid') { const valid = toIfcGlobalId(before as string); return !valid || valid === after; }
  // Een regel zonder bestaande ouder komt bovenaan te staan.
  if (key === 'parentId') return after === null;
  // Een logo zonder kop (via MCP) wordt een data-URL.
  return (key === 'logoLeft' || key === 'logoRight') && after === `data:image/png;base64,${String(before)}`;
}

/**
 * Welke gegevens uit het project staan niet, of anders, in wat er teruggelezen is? Ook velden die Calc
 * niet kent. Leeg is goed; anders noemt het de velden met de eerste regel waar het om gaat,
 * bijvoorbeeld `items.quantity (21.01 Metselwerk)`.
 */
export function lostFields(project: ProjectFile, readBack: ProjectFile | null): string[] {
  const lost = new Map<string, string>();
  const lose = (path: string, where: string) => { if (!lost.has(path)) lost.set(path, where ? `${path} (${where})` : path); };
  const compare = (before: unknown, after: unknown, key: string, path: string, where: string) => {
    if (NOT_COMPARED.has(key) || isEmpty(before)) return;
    if (Array.isArray(before)) {
      if (!Array.isArray(after) || after.length !== before.length) { lose(path, where); return; }
      // Regels staan na het lezen op volgorde van de boom; zoek ze dus op hun id.
      const ids = new Map(after.map((entry) => [idOf(entry), entry]));
      const byId = ids.size === after.length && before.every((entry) => ids.has(idOf(entry)));
      before.forEach((entry, i) => compare(entry, byId ? ids.get(idOf(entry)) : after[i], '', path, /(^|\.)items$/.test(path) ? nameOf(entry) : where));
    } else if (isObject(before)) {
      for (const [name, value] of Object.entries(before)) {
        compare(value, isObject(after) ? after[name] : undefined, name, path ? `${path}.${name}` : name, where);
      }
    } else if (!sameMeaning(key, before, after)) lose(path, where);
  };
  compare(JSON.parse(JSON.stringify(project)), readBack, '', '', '');
  return [...lost.values()];
}
