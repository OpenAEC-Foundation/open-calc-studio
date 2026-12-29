/**
 * Koppeling van één meetregel aan zijn bron (#161, idee en eerste versie van
 * Juan): een PDF-meting, een IFC-hoeveelheid of een cel van een werkblad.
 *
 * Het getal staat gewoon in het gekoppelde vak (`line[link.field]`); de
 * koppeling zegt alleen waar het vandaan komt. Zo rekenen de som, de vormen,
 * verwijzingen en alle exports zonder iets van koppelingen te weten. Verandert
 * de bron, dan zet `syncLinkedLines` het nieuwe getal in het vak. Is de bron
 * weg, dan blijft het laatste getal staan.
 */
import type { MeasurementField, MeasurementLine, MeasurementLineLink, QuantityLink } from '@/types/costModel';

/** Het vak waar een bron standaard in komt: een aantal (IFC, of stuks op een PDF) bij Aant., de rest bij Lengte. */
export function defaultLinkField(link: QuantityLink): MeasurementField {
  const counted = (link.source === 'ifc' && link.quantity === 'count') || (link.source === 'pdf' && link.kind === 'count');
  return counted ? 'count' : 'length';
}

/** Of een regel een bron kan krijgen: geen tussentotaal en geen toeslagregel. */
export function canLinkLine(line: Pick<MeasurementLine, 'subtotal' | 'surcharge'>): boolean {
  return !line.subtotal && line.surcharge === undefined;
}

/** De regel met `value` uit `link` in vak `field`; een formule in dat vak vervalt. */
export function linkLine(line: MeasurementLine, link: QuantityLink, value: number, field: MeasurementField = defaultLinkField(link)): MeasurementLine {
  const formulas = { ...(line.formulas ?? {}) };
  delete formulas[field];
  const { formulas: _old, ...rest } = line;
  return {
    ...rest,
    ...(Object.keys(formulas).length > 0 ? { formulas } : {}),
    [field]: value,
    link: { ...link, field } as MeasurementLineLink,
  };
}

/** De regel zonder bron; het getal blijft staan en is weer te typen. */
export function unlinkLine(line: MeasurementLine): MeasurementLine {
  const { link: _link, ...rest } = line;
  return rest;
}

/** Alleen de koppeling, zonder het vak: wat `QuantityLink` verwacht. */
export function linkSource(link: MeasurementLineLink): QuantityLink {
  const { field: _field, ...source } = link;
  return source as QuantityLink;
}

/**
 * Nieuwe getallen uit de bronnen. `resolve` geeft het getal van een bron, of
 * `null` als die er niet (meer) is: dan blijft het vak zoals het was. Zonder
 * verandering komt dezelfde lijst terug.
 */
export function syncLinkedLines(lines: MeasurementLine[], resolve: (link: QuantityLink) => number | null): MeasurementLine[] {
  let changed = false;
  const next = lines.map((line) => {
    if (!line.link) return line;
    const value = resolve(linkSource(line.link));
    if (value === null || !Number.isFinite(value) || value === line[line.link.field]) return line;
    changed = true;
    return { ...line, [line.link.field]: value };
  });
  return changed ? next : lines;
}

/** Kort label van de bron in het tabelletje: PDF, IFC of de cel ("B4"). */
export function linkBadge(link: Pick<MeasurementLineLink, 'source' | 'cellRef'>): string {
  if (link.source === 'spreadsheet') return (link.cellRef ?? '').toUpperCase();
  return link.source === 'pdf' ? 'PDF' : 'IFC';
}
