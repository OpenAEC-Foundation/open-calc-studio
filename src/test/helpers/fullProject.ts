import type {
  CostItem, CostSchedule, ExecutionData, ExecutionLock, OfferteDocument, OfferteImage, PaymentMilestone, ProjectFile, ProjectInfo, RowType, SubSheet, VariationOrder,
} from '@/types/costModel';
import { COST_ROW_TYPES } from '@/types/costModel';
import { FILE_FORMAT_VERSION } from '@/services/file/fileService';

/**
 * Een project waarin élk veld gevuld is. De `Required<…>`-types dwingen af dat een nieuw veld in
 * het datamodel hier ook een waarde krijgt, zodat de IFCX-test het meeneemt.
 */

const guid = (n: number) => `0${String(n).padStart(21, '0')}`;

const base = (id: string, parentId: string | null, rowType: RowType, sortOrder: number, depth: number, n: number): CostItem => ({
  id, parentId, rowType, sortOrder, depth, code: '', description: '', unit: 'st', quantity: null, materialPrice: null, laborPrice: null,
  unitPrice: 0, total: 0, isCollapsed: false, notes: '', ifcGuid: guid(n), staartPercentage: null, nr: '', normQuantity: null,
  normFactor: null, normDivisor: null, normUnitPrice: null, resourceType: null, resourceLibraryId: null, tariefGroep: null, verrekenbaar: null,
});

const everyField: Required<CostItem> = {
  ...base('post-1', 'hoofdstuk-1', 'begrotingspost', 1, 1, 2),
  code: '21.01', description: 'Beton storten\nC30/37, "ruw" ≤ 5 mm', unit: 'm³', quantity: 12.5, quantityPerParent: 0.6, materialPrice: 0, laborPrice: 43.21, unitPrice: 101.1, total: 1263.75,
  isCollapsed: true, notes: 'Let op: <pomp> nodig', nr: '7', staartPercentage: 0, resourceLibraryId: 'lib-1', verrekenbaar: 'F',
  staartItemBreakdown: { loon: 1, materiaal: 2, materieel: 3, stelpost: 4, onderaanneming: 5, bedrag: 6, subtotaal: 7, totaal: 8 },
  textBold: true, textItalic: false, textUnderline: true, textAlign: 'center', textSize: 14,
  staartBasis: 'kostprijs', staartDoelbedrag: 1000, staartVastBedrag: -5, staartAfrondingStap: 10, staartBtwBasis: 0, btwTarief: 'laag',
  normQuantity: 1.1, normFactor: 2, normDivisor: 3, normUnitPrice: 4.4, percentageBase: 'subtotal', resourceType: 'materieel',
  priceOrigin: { itemId: 'art-1', catalogueId: 'cat', catalogueVersion: '2026', source: 'Prijslijst', priceDate: null, currency: 'EUR', unit: 'm³', price: 99, appliedAt: '2026-12-01T10:00:00.000Z', locked: true },
  tariefGroep: 'C', labourRate: 51.5, excelLink: { filePath: 'C:\\calc\\blad.xlsx', sheet: 'Blad 1', cell: 'B2' }, branchId: 'variant-b',
  quantityLink: { source: 'spreadsheet', sheetId: 'blad/1', cellRef: 'B2' },
  quantityOrigin: { source: 'pdf', label: 'Vloer', sources: [{ id: 'pdf-1', name: 'plattegrond.pdf', page: 2, measurementId: 'm-1', elementIds: [1, 2], quantityKey: 'Qto/Area' }], formula: '2 × 6,25', value: 12.5, unit: 'm²', capturedAt: '2026-12-02T09:00:00.000Z', verified: false },
  measurementLines: [
    { id: 'r1', description: 'As A', count: 2, length: 5, width: null, height: 1.25, extra: { e: 1.05, h: 0 }, formulas: { count: '=1+1', e: '{r:r1:length}/5' }, link: { source: 'pdf', measurementId: 'm-1', kind: 'length', field: 'length' } },
    { id: 'r2', description: '', count: null, length: null, width: null, height: null, expression: 'a*b/2', formulas: {}, extra: {} },
    { id: 'r3', description: 'Tussen', count: null, length: null, width: null, height: null, subtotal: 'cumulative' },
    { id: 'r4', description: 'Zaagverlies', count: 0.1, length: 12.5, width: null, height: null, surcharge: 10 },
  ],
  measurementLinesCollapsed: true, measurementColumns: [{ key: 'e', name: 'verlies' }, { key: 'h', name: 'stuks per m' }],
  history: [
    { field: 'quantity', oldValue: null, newValue: 12.5, timestamp: '2026-12-03T08:00:00.000Z', user: 'test' },
    { field: 'description', oldValue: '', newValue: 'Beton', timestamp: '2026-12-03T08:01:00.000Z', user: 'test' },
    { field: 'textBold', oldValue: false, newValue: true, timestamp: '2026-12-03T08:02:00.000Z', user: 'test' },
  ],
  workReferences: [{ work: 'werk-storten', elements: ['vloer-1'] }, { work: 'werk-pompen' }],
};

export function fullItems(): CostItem[] {
  const chapter: CostItem = { ...base('hoofdstuk-1', null, 'chapter', 0, 0, 1), code: '21', description: 'Betonwerk' };
  // Codes die als JSON-sleutel lastig zijn: gehele getallen, dubbel, en `__proto__`.
  const tricky = ['10', '2', '2', '__proto__', ''].map((code, i): CostItem => ({ ...base(`regel-${i}`, 'post-1', 'regel', i, 2, 10 + i), code, description: `Regel ${i}`, quantity: i, total: i * 3, unitPrice: 3 }));
  const links: CostItem['quantityLink'][] = [
    { source: 'pdf', measurementId: 'm-1', kind: 'sum-area' },
    { source: 'ifc', fragmentId: 'f-1', quantity: 'volume' },
    { source: 'spreadsheet', sheetId: 'verdwenen-blad', cellRef: 'A1' },
  ];
  links.forEach((quantityLink, i) => { tricky[i].quantityLink = quantityLink; });
  const rest = COST_ROW_TYPES.filter((rowType) => !['chapter', 'begrotingspost', 'regel'].includes(rowType))
    .map((rowType, i): CostItem => ({ ...base(`rij/${rowType}`, null, rowType, 100 + i, 0, 50 + i), description: rowType, ...(rowType.startsWith('staart_') ? { staartPercentage: 2.5, unit: '%', quantity: 2.5 } : {}) }));
  return [chapter, structuredClone(everyField), ...tricky, ...rest];
}

const image: Required<OfferteImage> = { id: 'img-1', path: 'gevel.png', thumbnail: 'iVBORw0KGgo=', caption: 'Gevel', widthMm: 80 };

const projectInfo: Required<ProjectInfo> = {
  projectType: 'woning', architect: 'Architect', locatie: 'Zwijndrecht', bouwmethode: 'houtbouw', tekeningSoort: 'DO',
  renderImages: [image], projectFotos: [{ id: 'img-2', path: '', thumbnail: '' }], aanhefType: 'fam', aanhefNaam: 'De Vries',
};

/** Every field of the execution data filled, with a post that is no longer in the estimate. */
const milestone: Required<PaymentMilestone> = { id: 'ms-1', description: 'Ruwbouw gereed', percent: 40 };
const order: Omit<Required<VariationOrder>, 'chapterId' | 'prices' | 'direct' | 'extraOf' | 'extraQuantity'> = { id: 'mw-2', number: 'MW-02', description: 'Wand vervalt', amount: -430.5, approvedOn: '2026-11-12', less: true, droppedId: 'verwijderde-post', worth: 500, droppedQuantity: 6, droppedOf: 10 };
const lock: Required<ExecutionLock> = {
  date: '2026-12-01', contractSum: 8400, retentionPercent: 5, advancePayment: 1000, vatShare: 0.21, vatPercent: 21, estimated: false, milestones: [milestone],
  rows: [
    { kind: 'chapter', id: 'hoofdstuk-1', depth: 0, code: '21', description: 'Beton' },
    { kind: 'post', id: 'post-1', depth: 1, code: '21.10', description: 'Wand', under: 'hoofdstuk-1', unit: 'm²', quantity: 10, price: 50.5, amount: 505, inContract: true },
  ],
  missing: 1, factor: 1.2, variations: 769.5, excluded: ['hoofdstuk-1'], approved: ['verwijderd-hoofdstuk'], orders: ['mw-1', 'mw-2'],
  orderValues: [{ id: 'mw-2', number: 'MW-02', description: 'Wand vervalt', rowId: 'verwijderde-post', amount: -430.5, toDate: -430.5, rest: 69.5, keptQuantity: 4 }],
  value: { toDate: 3000, variationWork: 769.5, dropped: -430.5 },
};
const execution: Required<ExecutionData> = {
  terms: [
    { id: 't-1', number: 1, description: 'ruwbouw', periodStart: '2026-11-01', periodEnd: '2026-11-30', quantities: { 'post-1': 4.5, 'verwijderde-post': -1 },
      lines: { 'post-1': [{ id: 'l-1', description: 'As 1–4', count: 1, length: 4.5, width: null, height: null }] }, milestones: ['ms-1'], orderShares: { 'mw-1': 0.25 }, locked: lock },
    { id: 't-3', description: '', quantities: {} },
  ],
  milestones: [milestone, { id: 'ms-2', description: '', percent: 60 }], settleBy: 'milestones',
  baseline: { date: '2026-10-01', contractSum: 8400, directTotal: 7000, posts: { 'post-1': { quantity: 10, price: 50.5, code: '21.10', description: 'Wand', unit: 'm²', under: 'hoofdstuk-1' } }, chapters: { 'hoofdstuk-1': { code: '21', description: 'BETONWERK', under: 'hoofdstuk-0' } } },
  variations: [{ id: 'mw-1', number: 'MW-01', description: 'Extra raam', chapterId: 'hoofdstuk-1', amount: 1200, approvedOn: '2026-11-10', worth: 1150, prices: { 'post-9': 95.25 }, direct: 958.33 }, order, { id: 'mw-3', number: 'MW-03', description: 'Meer wand', extraOf: 'post-1', extraQuantity: 2.5 }],
};

export function fullSchedule(id: string): Required<CostSchedule> {
  return {
    id, name: 'Begroting / versie 2', description: 'Omschrijving', status: 'REVISED', predefinedType: 'TENDER', currency: 'MXN',
    projectName: '', projectNumber: '2026-01', client: 'Opdrachtgever', author: 'Calculator', reportDate: '2026-12-22', ifcGuid: guid(99),
    directCostsOnly: false, priceCountry: 'ES', country: 'MX', priceLibraries: ['country', 'own:1'],
    uitvoeringskosten: 6, algemeneKosten: 0, winstRisico: 5.5, tarieven: { A: 64, B: 43.5, D: 0 },
    staartRows: [{ label: 'AK', percentage: 6, loon: 1, materiaal: null, materieel: 2, stelpost: null, onderaanneming: 0, bedrag: 100, subtotaal: 6, totaal: 106, itemtype: 3 }],
    projectProperties: [{ id: 'p1', name: 'BVO', value: null, unit: 'm²', isDefault: true }, { id: 'p2', name: 'Verdiepingen', value: 3, unit: 'st' }],
    projectInfo,
    contract: { contractor: 'Aannemer', contractNumber: 'C-1', contractDate: '2026-11-01', contractSum: null, retentionPercent: 5, advancePayment: 1000, signContractor: 'J. de Wit', signClient: 'M. Jansen', signPlace: 'Deventer', signBoxes: true },
    execution,
    branches: [{ id: 'main', name: 'main', parentId: null }, { id: 'variant-b', name: 'Variant B', parentId: 'main', color: '#ff0000' }],
    branchesEnabled: true, activeBranchId: 'variant-b',
    reportLogoPreset: 'custom', changeTrackingSince: '2026-12-01T00:00:00.000Z', changeDisplayMode: 'cell', reportShowChanges: true,
    reportChapterTotalsOnly: false, reportShowVerrekenbaar: false, reportAmountsSubtotalsOnly: true, reportHeaderHeightMm: 9.5, reportHeaderLineColor: '#D97706',
    reportSignatures: { placeDate: true, place: 'Madrid', prepared: true, preparedBy: '', approved: true, approvedBy: 'Ana Ruiz', client: false },
    priceRounding: { line: 3, unitPrice: 2, total: 0 }, measurementDecimals: 0,
    offers: [
      { id: 'offer-1', name: 'Subcontractor A.xlsx', chosen: true, lines: [
        { code: '01.01', path: '01', unit: 'm²', quantity: 12.5, price: 31.4 }, { code: 'B2', path: '', unit: '', quantity: null, price: null }] },
      { id: 'offer-2', name: 'Supplier B.bc3', lines: [] },
    ],
    pdfWorkspace: { version: 1, activeSourceId: 'pdf-1', sources: [
      { id: 'pdf-1', fileName: 'plattegrond.pdf', dataBase64: 'JVBERi0=', pageScales: { 1: 35.28, 2: 17.6 },
        measurements: [{ id: 'm-1', label: 'Vloer', type: 'area', page: 2, value: 12.5, points: [{ x: 0, y: 1.5 }, { x: 10, y: 0 }], mmPerPoint: null, origin: 'open-pdf-studio', annotationId: 'a-1', originalAnnotation: { type: 'polygon', nested: [1, null, { x: 'y' }] }, sourceVerified: true }],
        revision: { label: 'B', previousSourceId: 'pdf-0', importedAt: '2026-12-02T00:00:00.000Z' } },
    ] },
    ifcTakeoff: {
      models: [{ id: 'model-1', fileName: 'woning.ifc', revision: { label: 'v2', importedAt: '2026-12-02T00:00:00.000Z' },
        elements: [{ id: 'model-1:12', expressId: 12, globalId: guid(7), name: 'Wand', type: 'IfcWall', quantities: [{ key: 'Qto/NetVolume', label: 'Qto · NetVolume', kind: 'volume', value: 2.1, unit: 'm³' }] }] }],
      entries: [{ fragmentId: 'f-1', label: 'Wanden', modelId: 'model-1', elementIds: [12], quantityKey: 'Qto/NetVolume', volume: 2.1, area: 0, length: 1, count: 1 }],
    },
    budgetExchange: { version: 1, format: 'xpwe', source: '<PweDocumento/>', fileName: 'computo.xpwe', directCostsOnly: true, references: { 'post-1': '1.1' },
      scheduleSnapshot: { name: 'Computo', currency: 'EUR' }, snapshot: fullItems().slice(0, 2) },
    gaebSource: { version: 1, source: '<GAEB/>', fileName: 'lv.x83', references: { 'post-1': '01.02.0030' } },
    ifcx: { schemaInHeader: true, works: [
      { path: 'werk-storten', attributes: { 'openaec::label': 'Storten', 'openaec::work': { name: 'Vloeren storten', description: 'Per verdieping', elements: ['vloer-1', 'vloer-2'] } } },
      { path: 'werk-pompen', attributes: { 'openaec::work': { name: 'Pompen', elements: [] } } },
    ] },
  };
}

const quotation: Required<OfferteDocument> = {
  id: 'offerte-1', type: 'particulier', offerteNummer: 'OF-1', offerteDatum: '2026-12-22', geldigheid: 30,
  geadresseerde: { naam: 'De Vries', adres: 'Straat 1', postcode: '1234 AB', plaats: 'Zwijndrecht' }, begeleidendSchrijven: 'Geachte',
  secties: [{ id: 's1', titel: 'Techniek', type: 'technisch', linkedChapterId: 'hoofdstuk-1', begeleidendeTekst: 'Tekst', items: [{
    id: 'si1', onderdeel: 'Vloer', omschrijving: 'Betonvloer', afbeeldingPath: null, linkedCostItemId: 'rij/tekstregel',
    properties: [{ id: 'pr1', name: 'Dikte', value: '200', unit: 'mm' }, { id: 'pr2', name: 'Kleur', value: '' }],
    layers: [{ id: 'l1', material: 'PIR', thickness: 100, function: 'isolatie', rcValue: null }],
    priceOverride: 0, pricePerUnit: 12, priceUnit: 'm²', isSelected: true, afbeeldingen: [image], subItems: ['a', 'b'],
  }] }, { id: 's2', titel: '', type: 'meerwerk', linkedChapterId: null, begeleidendeTekst: '', items: [] }],
  betalingstermijnen: [{ id: 'b1', beschrijving: 'Start', percentage: 40, toelichting: '' }],
  garanties: [{ id: 'g1', onderdeel: 'Dak', termijn: '10 jaar', toelichting: '', linkedCostItemIds: ['post-1', 'verwijderde-post'] }],
  voorwaarden: 'AVA', ondertekening: [{ naam: 'Jan', functie: 'Directeur', email: 'jan@example.org', telefoon: '010' }],
};

const sheet: Required<SubSheet> = {
  id: 'blad/1', name: 'Hoeveelheden', columns: 12, rows: 60, zoomLevel: 1.25, rowColors: { 3: '#ffff00' }, columnWidths: { A: 120.5 },
  cells: {
    B2: { value: '=2*6.25', computed: 12.5, format: 'number', bold: true, italic: false, align: 'right', decimals: 1, fontSize: 12,
      borders: { top: { style: 'solid', width: 2, color: '#000000' }, left: { style: 'dashed', width: 1, color: '#111111' } } },
    A1: { value: '' },
  },
};

export function fullProject(): ProjectFile {
  const { subSheets: _legacy, ...project }: Required<Omit<ProjectFile, 'ifcxSource'>> = {
    version: FILE_FORMAT_VERSION, createdAt: '2026-01-01T00:00:00.000Z', modifiedAt: '2026-12-22T09:00:00.000Z', brandSlug: 'custom', subSheets: [],
    schedule: fullSchedule('begroting-1'), items: fullItems(),
    companyInfo: { name: 'Bouwbedrijf', postalAddress: 'Postbus 1', postalCode: '1234 AB', postalCity: 'Zwijndrecht', visitAddress: 'Straat 1', visitCity: 'Zwijndrecht', phone: '010', fax: '', email: 'info@example.org', logoLeft: 'data:image/png;base64,iVBORw0KGgo=', logoRight: '' },
    resourceLibrary: [{ id: 'art-1', code: 'B1', description: 'Beton', unit: 'm³', resourceType: 'materiaal', defaultUnitPrice: null, category: 'beton', catalogueId: 'cat', catalogueVersion: '2026', currency: 'EUR', source: 'Prijslijst', priceDate: '2026-01-01', referenceUnitPrice: 99, originalUnit: 'm3', unitSupported: true }],
    spreadsheets: { sheets: [sheet, { id: 'blad-2', name: 'Leeg', columns: 10, rows: 50, cells: {} }], activeSheetId: 'blad-2' },
    offerte: quotation,
    snapshots: [
      // Dezelfde id's als het project zelf: zo gaat het ook als je een momentopname maakt.
      { id: 'snap-1', label: 'Versie 1', timestamp: '2026-12-10T00:00:00.000Z', type: 'verstuurd', notitie: 'Naar klant', schedule: fullSchedule('begroting-1'), items: fullItems(), offerte: quotation, totaalExclBtw: 1234.56 },
      { id: 'snap-2', label: '', timestamp: '2026-12-11T00:00:00.000Z', type: 'concept', notitie: '', schedule: fullSchedule('begroting-1'), items: [], totaalExclBtw: 0 },
    ],
  };
  return structuredClone(project);
}
