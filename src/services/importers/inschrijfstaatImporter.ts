import { readWorkbook } from '@/services/importers/safeWorkbook';
/**
 * Import an Inschrijfstaat RAW Excel file (.xls/.xlsx).
 * Reads the format produced by WpCalc/BasCalc/Open Calc Studio:
 *
 * Column A = row type: vk(header), vr(data), vs(subtotal), vt(total)
 * Column C = Code
 * Column D = Omschrijving
 * Column E = Hoeveelheid
 * Column F = Eenheid
 * Column G = S (verrekenbaar)
 * Column H = Eenheidsprijs
 * Column I = Bedrag
 */

import type { CostItem, CostSchedule, CompanyInfo, Verrekenbaarheid } from '@/types/costModel';
import { genIfcGuid, makeCostItem, normalizeUnit, readNumber, withUnreadableNumbers } from './core';
import { CURRENCY_CODES } from '@/utils/currencies';

/**
 * Een inschrijfstaat schrijft bij een post (vast bedrag) de valuta als eenheid
 * ("EUR"). Een bekende valutacode in de eenheidskolom is dus een post, en de
 * eerste zo'n code is de valuta van de begroting. Er wordt niet omgerekend.
 */
const CURRENCY_UNITS = new Set<string>(CURRENCY_CODES);

/** Cel als getal: echte getallen direct, tekst via readNumber ("€ 1.234,56"); onleesbare tekst wordt gemeld. */
const cellNumber = (v: unknown): number => (typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : readNumber(String(v ?? '')));

function unspaceTitle(text: string): string {
  // "A A N V A N G S W E R K" → "AANVANGSWERK"
  const stripped = text.replace(/\s+/g, '');
  if (stripped.length > 0 && stripped === stripped.toUpperCase()) {
    // Title case it
    return stripped.charAt(0) + stripped.slice(1).toLowerCase();
  }
  return stripped;
}

function isSpacedTitle(text: string): boolean {
  // Check if text is "X X X X X ..." pattern (single chars with spaces)
  const trimmed = text.trim();
  if (trimmed.length < 3) return false;
  // Every other character should be a space
  for (let i = 1; i < trimmed.length; i += 2) {
    if (trimmed[i] !== ' ') return false;
  }
  return true;
}

interface ParsedRow {
  type: string;       // vr, vs, vt
  code: string;
  description: string;
  quantity: number | null;
  unit: string;
  verrekenbaar: string;
  unitPrice: number;
  total: number;
}

/**
 * Determine hierarchy level from code:
 * - 1 digit (1-9) or 2 digits (10-99) → chapter
 * - 4 digits (1000-9999) → sub-chapter (also chapter)
 * - 6 digits (100010) → bestekspost (begrotingspost)
 * - "opm" → tekstregel
 */
function getRowInfo(code: string): { rowType: 'chapter' | 'begrotingspost' | 'tekstregel'; depth: number } {
  const c = code.trim();
  if (c.toLowerCase() === 'opm' || c === '') {
    return { rowType: 'tekstregel', depth: 0 };
  }
  const num = parseInt(c, 10);
  if (isNaN(num)) {
    return { rowType: 'tekstregel', depth: 0 };
  }
  if (c.length <= 2) {
    return { rowType: 'chapter', depth: 0 };
  }
  if (c.length <= 4) {
    return { rowType: 'chapter', depth: 1 };
  }
  return { rowType: 'begrotingspost', depth: 2 };
}

interface InschrijfstaatImport {
  schedule: CostSchedule;
  items: CostItem[];
  companyInfo?: CompanyInfo;
  warnings: string[];
}

export async function importInschrijfstaatFile(buffer: ArrayBuffer): Promise<InschrijfstaatImport> {
  const XLSX = await import('xlsx');
  // Onleesbare prijzen en bedragen geven een melding (knownbug 278).
  return withUnreadableNumbers(() => readInschrijfstaat(XLSX, buffer));
}

function readInschrijfstaat(XLSX: typeof import('xlsx'), buffer: ArrayBuffer): InschrijfstaatImport {
  const wb = readWorkbook(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const data: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  // Parse header info
  let companyName = '';
  let companyAddress = '';
  let companyCity = '';
  let projectName = '';
  let bestekNr = '';
  let opdrachtgever = '';

  for (let r = 0; r < Math.min(13, data.length); r++) {
    const rowType = String(data[r][0] || '').trim();
    if (rowType !== 'vk') continue;

    const colC = String(data[r][2] || '').trim();
    const colI = String(data[r][8] || '').trim();

    // Company info (rows 3-5 typically)
    if (r === 3 && colC) companyName = colC;
    if (r === 4 && colC) companyAddress = colC;
    if (r === 5 && colC) companyCity = colC;

    // Project info
    if (colC.startsWith('Project:')) projectName = colC.replace('Project:', '').trim();
    if (colI.startsWith('Bestek:')) bestekNr = colI.replace('Bestek:', '').trim();
    if (colI.startsWith('Opdrachtgever:')) opdrachtgever = colI.replace('Opdrachtgever:', '').trim();
  }

  // Parse data rows
  const parsedRows: ParsedRow[] = [];
  for (let r = 13; r < data.length; r++) {
    const rowType = String(data[r][0] || '').trim();
    if (rowType !== 'vr') continue; // Skip subtotals, totals

    const code = String(data[r][2] || '').trim();
    const desc = String(data[r][3] || '').trim();
    const qty = data[r][4] !== '' && data[r][4] !== null ? Number(data[r][4]) : null;
    const unit = String(data[r][5] || '').trim();
    const verr = String(data[r][6] || '').trim();
    const ehpr = cellNumber(data[r][7]);
    const bedr = cellNumber(data[r][8]);

    parsedRows.push({
      type: rowType,
      code,
      description: desc,
      quantity: isNaN(qty as number) ? null : qty,
      unit,
      verrekenbaar: verr,
      unitPrice: ehpr,
      total: bedr,
    });
  }

  // Build hierarchy
  const items: CostItem[] = [];
  let sortOrder = 0;
  let currentChapter: CostItem | null = null;
  let currentSubChapter: CostItem | null = null;
  let currency: string | null = null;

  for (const row of parsedRows) {
    const info = getRowInfo(row.code);

    // Unspace chapter titles
    let desc = row.description;
    if (info.rowType === 'chapter' && isSpacedTitle(desc)) {
      desc = unspaceTitle(desc);
    }

    const verr = (['V', 'A', 'N', 'F'].includes(row.verrekenbaar.toUpperCase())
      ? row.verrekenbaar.toUpperCase()
      : 'V') as Verrekenbaarheid;

    if (info.rowType === 'chapter' && info.depth === 0) {
      // Top-level chapter
      currentChapter = makeCostItem({
        code: row.code,
        description: desc,
        rowType: 'chapter',
        depth: 0,
        parentId: null,
        sortOrder: sortOrder++,
        total: row.total,
        verrekenbaar: verr,
      });
      items.push(currentChapter);
      currentSubChapter = null;
    } else if (info.rowType === 'chapter' && info.depth === 1) {
      // Sub-chapter
      currentSubChapter = makeCostItem({
        code: row.code,
        description: desc,
        rowType: 'chapter',
        depth: 1,
        parentId: currentChapter?.id ?? null,
        sortOrder: sortOrder++,
        total: row.total,
        verrekenbaar: verr,
      });
      items.push(currentSubChapter);
    } else if (info.rowType === 'begrotingspost') {
      // Bestekspost
      const parentId = currentSubChapter?.id ?? currentChapter?.id ?? null;
      // Een post met alleen een bedrag (stelpost, post zonder aantal of
      // eenheidsprijs) moet na herberekenen dat bedrag houden: zonder aantal
      // wordt het 1 × bedrag, zonder eenheidsprijs bedrag ÷ aantal.
      let quantity = row.quantity;
      let price = row.unitPrice;
      if (row.total !== 0 && price === 0) {
        if (!quantity) quantity = 1;
        price = row.total / quantity;
      }
      const unitCode = row.unit.trim().toUpperCase();
      const isCurrencyUnit = CURRENCY_UNITS.has(unitCode);
      if (isCurrencyUnit && !currency) currency = unitCode;
      items.push(makeCostItem({
        code: row.code,
        description: desc,
        rowType: 'begrotingspost',
        depth: parentId ? (currentSubChapter ? 2 : 1) : 0,
        parentId,
        sortOrder: sortOrder++,
        quantity,
        unit: isCurrencyUnit ? 'post' : normalizeUnit(row.unit),
        normUnitPrice: price,
        unitPrice: price,
        total: row.total,
        verrekenbaar: verr,
      }));
    } else if (info.rowType === 'tekstregel') {
      // Opmerking / tekstregel
      const parentId = currentSubChapter?.id ?? currentChapter?.id ?? null;
      items.push(makeCostItem({
        code: row.code,
        description: desc,
        rowType: 'tekstregel',
        depth: parentId ? (currentSubChapter ? 2 : 1) : 0,
        parentId,
        sortOrder: sortOrder++,
      }));
    }
  }

  const schedule: CostSchedule = {
    id: bestekNr || crypto.randomUUID(),
    name: projectName || 'Inschrijfstaat',
    description: bestekNr,
    status: 'DRAFT',
    predefinedType: 'TENDER',
    currency: currency ?? 'EUR',
    projectName: projectName,
    projectNumber: bestekNr,
    client: opdrachtgever,
    author: companyName,
    ifcGuid: genIfcGuid(), // een IFC GlobalId, geen UUID van 36 tekens (knownbug 153)
    uitvoeringskosten: 0,
    algemeneKosten: 0,
    winstRisico: 0,
  };

  const companyInfo: CompanyInfo | undefined = companyName ? {
    name: companyName,
    postalAddress: companyAddress,
    postalCity: companyCity,
    visitAddress: '',
    visitCity: '',
    phone: '',
    fax: '',
    email: '',
    logoLeft: '',
    logoRight: '',
  } : undefined;

  return { schedule, items, companyInfo, warnings: [] };
}
