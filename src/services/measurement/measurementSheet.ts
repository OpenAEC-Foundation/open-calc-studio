/**
 * Afmetingenstaat als rapport (#45): per post met meetregels de regels met
 * hun uitkomst, onder de hoofdstukken waarin de post staat.
 *
 * De uitkomsten worden hier berekend (regelformules, tussentotalen) en zo naar
 * beide uitvoerwegen gestuurd: de PDF-generator in Rust
 * (`ReportRequest.measurement_sheet`) en de HTML-print in de browser. Zo
 * rekent het rapport precies zoals het grid, zonder tweede rekenkern in Rust.
 */
import type { CostItem, MeasurementColumn, MeasurementLine } from '@/types/costModel';
import { MEASUREMENT_DECIMALS, isSurchargeLine, lineValue, measurementSum, quantityMatchesLines, subtotalValue } from './measurementLines';
import { decimalSeparator } from '@/utils/formatting';
import { shapeOfLine, type MeasurementShapeKey } from './measurementShapes';

export interface MeasurementSheetLine {
  description: string;
  count: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
  /** Regelformule ("a*b*c/2"), anders null. */
  expression: string | null;
  /** Standaardvorm (#132) als de regelformule er een is; het rapport toont dan de naam in plaats van de formule. */
  shape: MeasurementShapeKey | null;
  /** Tussentotaalregel: 'partial' of 'cumulative'; gewone regel: null. */
  subtotal: 'partial' | 'cumulative' | null;
  /** Uitkomst van de regel, of bij een tussentotaal de som die hij toont. */
  value: number;
  /**
   * Ingevulde eigen kolommen (#139), in kolomvolgorde. Elke post kan andere
   * kolommen hebben, dus het rapport zet ze achter de omschrijving.
   */
  extras: { name: string; value: number }[];
}

export type MeasurementSheetEntry =
  | { kind: 'chapter'; depth: number; code: string; description: string }
  | {
    kind: 'post';
    depth: number;
    code: string;
    description: string;
    unit: string;
    /** De hoeveelheid zoals die in de begroting staat. */
    quantity: number | null;
    /** Som van de meetregels. */
    sum: number;
    /** Of de hoeveelheid de som is (zie quantityMatchesLines); zo niet, dan meldt het rapport dat. */
    quantityMatches: boolean;
    /** Decimalen van de afmetingenstaat (#139): de afdruk toont tot zoveel decimalen (minstens 3). */
    decimals: number;
    lines: MeasurementSheetLine[];
  };

function sheetLine(lines: readonly MeasurementLine[], index: number, decimals: number, columns: readonly MeasurementColumn[], decimalMark: string): MeasurementSheetLine {
  const line = lines[index];
  const extras = line.subtotal ? [] : columns
    .map((c) => ({ name: c.name, value: line.extra?.[c.key] }))
    .filter((e): e is { name: string; value: number } => e.value != null && Number.isFinite(e.value));
  return {
    // Een toeslagregel (#198) noemt zijn percentage; aantal × lengte staan er als gewone getallen.
    description: isSurchargeLine(line) ? `${line.description ?? ''} (${String(line.surcharge).replace('.', decimalMark)} %)`.trim() : line.description ?? '',
    count: line.count ?? null,
    length: line.length ?? null,
    width: line.width ?? null,
    height: line.height ?? null,
    expression: !line.subtotal && line.expression ? line.expression : null,
    shape: shapeOfLine(line)?.key ?? null,
    subtotal: line.subtotal ?? null,
    value: line.subtotal ? subtotalValue(lines, index, decimals) : lineValue(line, decimals),
    extras,
  };
}

/** De meetregels van één post zoals de afmetingenstaat ze toont (ook voor de Spaanse projectdocumenten, #161). */
export function measurementSheetLines(item: CostItem, decimals: number = MEASUREMENT_DECIMALS, decimalMark: ',' | '.' = decimalSeparator()): MeasurementSheetLine[] {
  const lines = item.measurementLines ?? [];
  return lines.map((_, index) => sheetLine(lines, index, decimals, item.measurementColumns ?? [], decimalMark));
}

/**
 * De afmetingenstaat van `items` (in documentvolgorde, al gefilterd op de
 * gekozen variant): alleen posten met meetregels, elk voorafgegaan door de
 * hoofdstukken erboven die nog niet getoond zijn.
 */
export function buildMeasurementSheet(items: readonly CostItem[], decimals: number = MEASUREMENT_DECIMALS, decimalMark: ',' | '.' = decimalSeparator()): MeasurementSheetEntry[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const shownChapters = new Set<string>();
  const entries: MeasurementSheetEntry[] = [];
  let lastChapterId: string | null = null;
  const pushChapter = (chapter: CostItem) => {
    entries.push({ kind: 'chapter', depth: chapter.depth, code: chapter.code ?? '', description: chapter.description ?? '' });
    lastChapterId = chapter.id;
  };

  for (const item of items) {
    const lines = item.measurementLines;
    if (!lines?.length) continue;

    // Hoofdstukken boven de post, van boven naar beneden.
    const chapters: CostItem[] = [];
    const seen = new Set<string>();
    let parentId = item.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (parent.rowType === 'chapter') chapters.unshift(parent);
      parentId = parent.parentId;
    }
    for (const chapter of chapters) {
      if (shownChapters.has(chapter.id)) continue;
      shownChapters.add(chapter.id);
      pushChapter(chapter);
    }
    // Kwam er sinds het eigen hoofdstuk een subhoofdstuk, dan herhaalt de kop;
    // anders lijkt de post bij dat subhoofdstuk te horen.
    const own = chapters[chapters.length - 1];
    if (own && own.id !== lastChapterId) pushChapter(own);

    entries.push({
      kind: 'post',
      depth: item.depth,
      code: item.code ?? '',
      description: item.description ?? '',
      unit: item.unit ?? '',
      quantity: item.quantity ?? null,
      sum: measurementSum(lines, decimals),
      quantityMatches: quantityMatchesLines(item, decimals),
      decimals,
      lines: measurementSheetLines(item, decimals, decimalMark),
    });
  }
  return entries;
}
