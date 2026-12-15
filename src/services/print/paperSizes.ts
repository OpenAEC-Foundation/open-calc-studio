import type { PageOrientation, PageSize } from '@/state/slices/uiSlice';

/**
 * Papierformaten van de rapporten, staand, in mm. Letter en Tabloid zijn de
 * Amerikaanse maten (8,5 × 11 en 11 × 17 inch); Mexico drukt op Letter (#161).
 * De Rust-motor (reports/generator.rs) en de Typst-sjablonen kennen dezelfde
 * vier maten.
 */
export const PAPER_SIZES: Record<PageSize, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  Letter: { width: 215.9, height: 279.4 },
  Tabloid: { width: 279.4, height: 431.8 },
};

/** Breedte en hoogte van het vel in mm, met de stand toegepast. Onbekend formaat → A4. */
export function paperMm(size: PageSize, orientation: PageOrientation): { width: number; height: number } {
  const paper = PAPER_SIZES[normalizePageSize(size) ?? 'A4'];
  return orientation === 'landscape' ? { width: paper.height, height: paper.width } : { ...paper };
}

/** Waarde voor `size` in CSS @page, in mm: Tabloid heeft geen CSS-sleutelwoord. */
export function cssPageSize(size: PageSize, orientation: PageOrientation): string {
  const { width, height } = paperMm(size, orientation);
  return `${width}mm ${height}mm`;
}

/** Normalise API/settings values consistently with the native PDF generators. */
export function normalizePageSize(value: unknown): PageSize | null {
  if (typeof value !== 'string') return null;
  return (Object.keys(PAPER_SIZES) as PageSize[]).find(size => size.toLowerCase() === value.trim().toLowerCase()) ?? null;
}

/** Initial choice only; a saved explicit preference always wins. */
export function defaultPageSize(country: string | null | undefined): PageSize {
  return ['MX', 'US'].includes(country?.toUpperCase() ?? '') ? 'Letter' : 'A4';
}
