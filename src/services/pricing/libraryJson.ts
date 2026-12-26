import type { ResourceLibraryItem, ResourceType, CostUnit } from '@/types/costModel';
import { matchUnit, REC20_UNITS } from '@/services/importers/core';

/** Map GWW category name to ResourceType */
function mapCategoryToResourceType(category: string): ResourceType {
  const c = category.toUpperCase();
  if (c.includes('MANUREN') || c.includes('PERSONEEL')) return 'arbeid';
  if (c.includes('MACHINE')) return 'materieel';
  if (c.includes('ONDERAANNEMING')) return 'onderaannemer';
  if (c.includes('ZAND') || c.includes('GRIND') || c.includes('PRODUKT') || c.includes('BESTRATING')) return 'materiaal';
  return 'overig';
}

/**
 * Unit of a library article. Suppliers write units in their own way: a known
 * spelling or trade code (stuks, MTR) becomes the unit of the app, any other
 * unit (ROL, PAK, 100 ST) stays exactly as written, as the estimate imports
 * do. The price is per that unit, so it is right without a conversion (#339).
 * Never silently pieces.
 */
function libraryUnit(raw: string): CostUnit {
  const unit = raw.trim();
  if (!unit) return 'st';
  // "u" is an hour in Dutch and a piece in Spanish lists: leave it as written.
  if (/^(u|eur)\.?$/i.test(unit)) return unit as CostUnit;
  return REC20_UNITS[unit.toUpperCase()] ?? matchUnit(unit) ?? (unit as CostUnit);
}

/**
 * Catalogue ID of a library file: `id`, else `catalogueId`, else `name`.
 * Part of every article ID, so price links in saved estimates depend on it.
 */
export function catalogueIdOf(json: unknown): string {
  const data = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  return String(data.id ?? data.catalogueId ?? data.name ?? 'user-library');
}

/** Parse a library JSON file (built-in or imported) into ResourceLibraryItem[] */
export function parseLibraryJson(json: unknown): ResourceLibraryItem[] {
  if (!json || typeof json !== 'object') return [];
  const data = json as Record<string, unknown>;
  const resources = data.resources;
  if (!Array.isArray(resources)) return [];

  const catalogueId = catalogueIdOf(data);
  const ids = new Set<string>();
  return resources.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid catalogue article.');
    const r = raw as Record<string, unknown>;
    const articleId = String(r.id ?? r.code ?? '');
    if (!articleId) throw Error('Each catalogue article requires an id or code.');
    const id = `${encodeURIComponent(catalogueId)}:${encodeURIComponent(articleId)}`;
    if (ids.has(id)) throw Error(`Duplicate catalogue article: ${articleId}`);
    ids.add(id);
    if (r.defaultUnitPrice != null && (typeof r.defaultUnitPrice !== 'number' || !Number.isFinite(r.defaultUnitPrice) || r.defaultUnitPrice < 0)) throw Error('Catalogue prices must be finite, nonnegative numbers.');
    return {
    catalogueId,
    catalogueVersion: String(data.version ?? 'unversioned'),
    currency: typeof (r.currency ?? data.currency) === 'string' ? String(r.currency ?? data.currency) : undefined,
    source: typeof r.source === 'string' ? r.source : undefined,
    priceDate: typeof r.priceDate === 'string' ? r.priceDate : null,
    referenceUnitPrice: typeof r.referenceUnitPrice === 'number' ? r.referenceUnitPrice : null,
    originalUnit: String(r.unit ?? 'st'),
    unitSupported: true,
    id,
    code: String(r.code ?? ''),
    description: String(r.description ?? ''),
    unit: libraryUnit(String(r.unit ?? 'st')),
    resourceType: ['arbeid','materiaal','materieel','onderaannemer','overig'].includes(String(r.resourceType)) ? r.resourceType as ResourceType : mapCategoryToResourceType(String(r.category ?? '')),
    defaultUnitPrice: typeof r.defaultUnitPrice === 'number' ? r.defaultUnitPrice : null,
    category: r.subCategory ? String(r.subCategory) : String(r.category ?? ''),
  }; });
}
