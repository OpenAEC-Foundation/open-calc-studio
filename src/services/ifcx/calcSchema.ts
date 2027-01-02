/**
 * Het Calc-deel van het gedeelde OpenAEC IFCX-schema (`parts/open-calc-studio.ifcx`
 * in github.com/OpenAEC-Foundation/ifcx-schema).
 *
 * Hier staat per veld van een Calc-project hoe het in IFCX heet. `writeProject` en
 * `readProject` gebruiken dezelfde beschrijvingen, en `npm run generate:ifcx-schema`
 * maakt er het schemabestand van. Elk veld van de types in `costModel.ts` moet een plek
 * hebben: ontbreekt er een, dan geeft de typecheck een fout.
 *
 * Namen zijn Engels en in gewone taal, zodat andere tools ze kunnen lezen. Wat al in het
 * gedeelde schema staat (`openaec::label`, `openaec::quantity`, `openaec::links`,
 * `openaec::cost::estimateItem`, `openaec::work::reference`, `bsi::ifc::…`) wordt gebruikt en hier niet opnieuw
 * beschreven.
 *
 * Een naam zegt wat het getal is, ook als het veld in Calc anders heet: `normFactor` is de
 * productiecapaciteit waar het verbruik door gedeeld wordt.
 */
import type {
  BetalingsTermijn, Branch, CellBorder, CellBorders, CompanyInfo, ContractBaseline, ContractInfo, CostItem,
  CostSchedule, EstimateOffer, ExcelLink, ExecutionData, ExecutionLock, ExecutionLockRow, ExecutionTerm, FieldChange,
  Garantie, MeasurementCell, MeasurementColumn, MeasurementColumnKey, MeasurementField, MeasurementLine, OfferLine,
  OfferteDocument, OfferteGeadresseerde, OfferteImage, OfferteMaterialLayer, OfferteProperty, OfferteSection,
  OfferteSectionItem, Ondertekenaar, OrderValue, PaymentMilestone, PriceOrigin, PriceRounding, ProjectFile, ProjectInfo,
  ProjectProperty, ProjectSnapshot, ReportSignatures, ResourceLibraryItem, ResourceType, RowType, StaartItemBreakdown,
  StagartRow, SubSheet, SubSheetCell, VariationOrder, WorkReference,
} from '@/types/costModel';
import type { DxfFrame, PdfPoint, PdfSource, PdfWorkspace, SavedPdfMeasurement } from '@/types/pdfWorkspace';
import type { BudgetExchangeSource } from '@/services/exchange/types';
import type { GaebSource } from '@/services/export/gaebX84Exporter';
import type { IfcTakeoff, TakeoffElement, TakeoffEntry, TakeoffModel, TakeoffQuantity } from '@/services/ifc/ifcTakeoff';
import type { QuantityOrigin } from '@/services/quantity/quantityOrigin';
import {
  anything, attribute, choice, choiceOf, dateTime, defaulted, dictionary, flag, integer, list, nullable, object, objectDictionary,
  optional, real, reference, required, text, textAs, whole,
  type Codec, type Field, type ValueDescription,
} from './codec';

/** Id van een knoop. Staat er alleen als het pad van de knoop anders is; dan is het pad de id. */
const nodeId = optional('id', text) as unknown as Field<string>;
/** Een vast getal (formaatversie van een onderdeel) of een beperkte reeks getallen. */
const integerAs = <T extends number>() => integer as unknown as Codec<T>;

// ── Begrotingsregels ──

const rowKind = choice<RowType>({
  chapter: 'chapter',
  begrotingspost: 'item',
  bewakingspost: 'controlItem',
  regel: 'resource',
  tekstregel: 'text',
  witregel: 'blankLine',
  staart_ukk: 'markupSiteCosts',
  staart_ak: 'markupOverheads',
  staart_wr: 'markupProfitAndRisk',
  staart_ak_oa: 'markupSubcontractOverheads',
  staart_abk: 'markupGeneralOverheads',
  staart_garanties: 'markupGuarantees',
  staart_wvpm: 'markupPreparationAndManagement',
  staart_risico: 'markupRisk',
  staart_winst: 'markupProfit',
  staart_verzekering: 'markupInsurance',
  staart_btw: 'vat',
  staart_btw_laag: 'vatLow',
  staart_afronding: 'rounding',
});

const resourceKind = choice<ResourceType>({
  arbeid: 'labour', materiaal: 'material', materieel: 'equipment', onderaannemer: 'subcontractor', overig: 'other',
});

const item = attribute<CostItem>();

const itemCore = item('openaec::calc::estimateLine', {
  id: nodeId,
  rowType: required('kind', rowKind, 'begrotingspost'),
  sortOrder: required('sortOrder', real, 0),
  nr: defaulted('number', text, ''),
  unit: required('unit', textAs<CostItem['unit']>(), 'st'),
  quantity: nullable('quantity', real),
  quantityPerParent: optional('quantityPerItemUnit', real),
  btwTarief: optional('vatRate', choice({ hoog: 'high', laag: 'low' })),
  verrekenbaar: nullable('settlement', choice({ V: 'adjustable', A: 'offer', N: 'notAdjustable', F: 'fictitious' })),
  branchId: optional('variant', text),
  resourceLibraryId: nullable('priceArticle', text),
  notes: defaulted('notes', text, ''),
  isCollapsed: defaulted('collapsed', flag, false),
});

/**
 * `unitPrice` staat alleen in het bestand als het een prijs per eenheid is: bij een post, en bij een
 * bewakingspost met een eigen prijs. Calc bewaart in hetzelfde veld bij een middel het regelbedrag,
 * bij een opslag de grondslag ÷ 100 en bij een bewakingspost de som van de regels eronder; zie
 * `priceFields`.
 */
export const PRICE_KEY = 'openaec::calc::price';
const itemPrice = item(PRICE_KEY, {
  materialPrice: nullable('material', real),
  laborPrice: nullable('labour', real),
  unitPrice: defaulted('unitPrice', real, 0),
  total: required('total', real, 0),
});

type PriceAttribute = { unitPrice?: number; sumOfUnitPrices?: number; total?: number };
/** Wat Calc in `unitPrice` heeft staan bij een regel die geen post is, als er niets bijzonders is. */
const impliedUnitPrice = (item: CostItem) => {
  if (item.rowType === 'regel') return item.total ?? 0;
  const markup = item.rowType.startsWith('staart_') && item.rowType !== 'staart_afronding';
  return markup ? (item.staartItemBreakdown?.bedrag ?? 0) / 100 : 0;
};
const isPricePerUnit = (item: CostItem, price: number) =>
  item.rowType === 'begrotingspost' || (item.rowType === 'bewakingspost' && price !== 0 && (item.quantity ?? 0) * price === item.total);
export const priceFields = {
  afterWrite(item: CostItem, price: PriceAttribute) {
    const value = price.unitPrice ?? 0;
    if (isPricePerUnit(item, value)) return;
    delete price.unitPrice;
    if (value !== impliedUnitPrice(item)) price.sumOfUnitPrices = value;
  },
  afterRead(item: CostItem, price: PriceAttribute | undefined) {
    if (item.rowType === 'begrotingspost' || typeof price?.unitPrice === 'number') return;
    item.unitPrice = typeof price?.sumOfUnitPrices === 'number' ? price.sumOfUnitPrices : impliedUnitPrice(item);
  },
};

const itemResource = item('openaec::calc::resource', {
  resourceType: nullable('kind', resourceKind),
  normQuantity: nullable('norm', real),
  normFactor: nullable('productionCapacity', real),
  normDivisor: nullable('legacyDivisor', real),
  normUnitPrice: nullable('resourceUnitPrice', real),
  percentageBase: optional('percentageOf', choice({ running: 'precedingLines', labour: 'precedingLabour', subtotal: 'roundedSubtotal' })),
  tariefGroep: nullable('labourRateGroup', textAs<'A' | 'B' | 'C'>()),
  labourRate: optional('labourRate', real),
});

const itemMarkup = item('openaec::calc::markup', {
  staartPercentage: nullable('percentage', real),
  staartBasis: optional('base', choice({ cumulatief: 'runningTotal', kostprijs: 'directCosts' })),
  staartDoelbedrag: optional('targetAmount', real),
  staartVastBedrag: optional('fixedAmount', real),
  staartAfrondingStap: optional('roundingStep', real),
  staartBtwBasis: optional('vatBase', real),
  staartItemBreakdown: optional('breakdown', object<StaartItemBreakdown>('markup.breakdown', {
    loon: required('labour', real, 0),
    materiaal: required('material', real, 0),
    materieel: required('equipment', real, 0),
    stelpost: required('provisional', real, 0),
    onderaanneming: required('subcontract', real, 0),
    bedrag: required('base', real, 0),
    subtotaal: required('amount', real, 0),
    totaal: required('runningTotal', real, 0),
  })),
});

/** Alle soorten koppelingen in één vorm; `source` zegt welke velden erbij horen. */
interface AnyQuantityLink {
  source: 'spreadsheet' | 'pdf' | 'ifc';
  sheetId?: string;
  cellRef?: string;
  measurementId?: string;
  kind?: 'length' | 'area' | 'count' | 'sum-length' | 'sum-area';
  fragmentId?: string;
  quantity?: 'volume' | 'area' | 'length' | 'count';
}

const quantityOrigin = object<QuantityOrigin>('quantityOrigin', {
  source: required('source', textAs<QuantityOrigin['source']>(), 'manual'),
  label: required('label', text, ''),
  sources: required('sources', list(object<QuantityOrigin['sources'][number]>('quantityOrigin.sources', {
    id: required('id', text, ''),
    name: required('name', text, ''),
    page: optional('page', integer),
    measurementId: optional('measurement', text),
    elementIds: optional('expressIds', list(integer)),
    quantityKey: optional('quantityKey', text),
  })), []),
  formula: required('formula', text, ''),
  value: nullable('value', real),
  unit: required('unit', text, ''),
  capturedAt: optional('capturedAt', dateTime),
  verified: optional('verified', flag),
});

/** De velden van een koppeling: van een hoeveelheid, en van een vak van een meetregel (#161). */
const quantityLinkFields = {
  source: required('source', choiceOf('spreadsheet', 'pdf', 'ifc'), 'spreadsheet'),
  sheetId: optional('sheet', reference('sheet')),
  cellRef: optional('cell', text),
  measurementId: optional('measurement', text),
  kind: optional('measure', choice({ length: 'length', area: 'area', count: 'count', 'sum-length': 'sumOfLengths', 'sum-area': 'sumOfAreas' })),
  fragmentId: optional('takeoffEntry', text),
  quantity: optional('modelQuantity', choiceOf('volume', 'area', 'length', 'count')),
};

const itemQuantitySource = item('openaec::calc::quantitySource', {
  quantityLink: optional('link', object<AnyQuantityLink>('quantityLink', quantityLinkFields) as unknown as Codec<NonNullable<CostItem['quantityLink']>>),
  quantityOrigin: optional('origin', quantityOrigin),
  excelLink: optional('excel', object<ExcelLink>('excelLink', {
    filePath: required('file', text, ''),
    sheet: required('sheet', text, ''),
    cell: required('cell', text, ''),
  })),
});

const measurementLine = object<MeasurementLine>('measurementLine', {
  id: required('id', text, ''),
  description: required('description', text, ''),
  count: nullable('count', real),
  length: nullable('length', real),
  width: nullable('width', real),
  height: nullable('height', real),
  // Per kolom een regel in plaats van een vast veld per letter: zo kunnen er later kolommen bij.
  extra: optional('extraValues', dictionary('column', 'value', real) as Codec<Partial<Record<MeasurementColumnKey, number>>>),
  formulas: optional('formulas', dictionary('column', 'formula', text) as Codec<Partial<Record<MeasurementCell, string>>>),
  expression: optional('expression', text),
  subtotal: optional('subtotal', choiceOf('partial', 'cumulative')),
  surcharge: optional('surchargePercentage', real),
  // Bron van één vak van de regel (#161); het getal staat ook gewoon in dat vak.
  link: optional('source', object<AnyQuantityLink & { field: MeasurementField }>('measurementLine.source', {
    ...quantityLinkFields,
    field: required('dimension', choiceOf<MeasurementField>('count', 'length', 'width', 'height'), 'length'),
  }) as unknown as Codec<NonNullable<MeasurementLine['link']>>),
});

export const MEASUREMENTS_KEY = 'openaec::calc::measurements';
const itemMeasurements = item(MEASUREMENTS_KEY, {
  measurementLines: optional('lines', list(measurementLine)),
  measurementColumns: optional('extraColumns', list(object<MeasurementColumn>('measurementColumn', {
    key: required('column', textAs<MeasurementColumnKey>(), 'e'),
    name: required('name', text, ''),
  }))),
  measurementLinesCollapsed: optional('collapsed', flag),
});

const itemPriceSource = whole<CostItem>()('openaec::calc::priceSource', 'priceOrigin', object<PriceOrigin>('priceOrigin', {
  itemId: required('priceArticle', text, ''),
  catalogueId: required('catalogue', text, ''),
  catalogueVersion: required('catalogueVersion', text, ''),
  source: required('source', text, ''),
  priceDate: nullable('priceDate', dateTime),
  currency: required('currency', text, ''),
  unit: required('unit', textAs<PriceOrigin['unit']>(), 'st'),
  price: required('price', real, 0),
  appliedAt: required('appliedAt', dateTime, ''),
  locked: required('locked', flag, false),
}));

const itemTextStyle = item('openaec::calc::textStyle', {
  textBold: optional('bold', flag),
  textItalic: optional('italic', flag),
  textUnderline: optional('underline', flag),
  textAlign: optional('align', choiceOf('left', 'center', 'right')),
  textSize: optional('size', real),
});

/** Oude of nieuwe waarde: tekst, getal of ja/nee. IFCX kent geen keuze tussen typen, vandaar drie velden. */
const changedValue: Codec<string | number | boolean> = {
  description: { dataType: 'Object', objectRestrictions: { values: {
    text: { dataType: 'String', optional: true }, number: { dataType: 'Real', optional: true }, flag: { dataType: 'Boolean', optional: true },
  } } },
  write: (v) => (typeof v === 'string' ? { text: v } : typeof v === 'boolean' ? { flag: v } : Number.isFinite(v) ? { number: v } : undefined),
  read: (raw) => {
    if (!raw || typeof raw !== 'object') return undefined;
    const v = raw as Record<string, unknown>;
    for (const value of [v.text, v.number, v.flag]) if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    return undefined;
  },
};

const historyEntry = object<FieldChange>('history', {
  field: required('field', text, ''),
  oldValue: nullable('old', changedValue),
  newValue: nullable('new', changedValue),
  timestamp: required('timestamp', dateTime, ''),
  user: required('user', text, ''),
});

/** Veld van een regel → naam in het schema (`resource.norm`), met de vertaling van vaste keuzes. */
let changedFields: Map<string, { path: string; codec?: Codec<string> }> | undefined;
function changedFieldsOf(): NonNullable<typeof changedFields> {
  if (changedFields) return changedFields;
  changedFields = new Map([['code', { path: 'code' }], ['description', { path: 'description' }]]);
  for (const { key, fields } of [itemCore, itemPrice, itemResource, itemMarkup, itemQuantitySource, itemMeasurements, itemTextStyle]) {
    for (const [native, field] of Object.entries(fields) as [string, Field<unknown>][]) {
      const codec = field.codec as Codec<unknown>;
      changedFields.set(native, {
        path: `${key.slice(key.lastIndexOf(':') + 1)}.${field.name}`,
        ...(codec.description.dataType === 'Enum' ? { codec: codec as Codec<string> } : {}),
      });
    }
  }
  return changedFields;
}
/** Een wijziging noemt het veld zoals het in dit schema heet; een onbekend veld blijft zoals het is. */
const changedField: Codec<FieldChange> = {
  description: historyEntry.description,
  write(change, refs) {
    const known = changedFieldsOf().get(change.field);
    const name = (v: FieldChange['oldValue']) => (known?.codec && typeof v === 'string' ? known.codec.write(v, refs) as string ?? v : v);
    return historyEntry.write({ ...change, field: known?.path ?? change.field, oldValue: name(change.oldValue), newValue: name(change.newValue) }, refs);
  },
  read(raw, refs) {
    const change = historyEntry.read(raw, refs);
    if (!change) return undefined;
    const known = [...changedFieldsOf()].find(([, { path }]) => path === change.field);
    if (!known) return change;
    const value = (v: FieldChange['oldValue']) => (known[1].codec && typeof v === 'string' ? known[1].codec.read(v, refs) ?? v : v);
    return { ...change, field: known[0], oldValue: value(change.oldValue), newValue: value(change.newValue) };
  },
};
const itemHistory = whole<CostItem>()('openaec::calc::history', 'history', list(changedField));

/** Paden uit een ander bestand: die blijven letterlijk staan, anders wijst een planning ergens anders heen. */
const foreignPath: Codec<string> = { ...text, description: { dataType: 'Reference' } };
/** Gedeeld attribuut (#232); de definitie staat in `parts/work.ifcx`. */
export const ITEM_WORK = whole<CostItem>()('openaec::work::reference', 'workReferences', list(object<WorkReference>('workReference', {
  work: required('work', foreignPath, ''),
  elements: optional('elements', list(foreignPath)),
})));

/** Alle attributen van een begrotingsregel die uit `CostItem` komen. */
export const ITEM_ATTRIBUTES = [
  itemCore, itemPrice, itemResource, itemMarkup, itemQuantitySource, itemMeasurements, itemPriceSource, itemTextStyle, itemHistory, ITEM_WORK,
] as const;
export const ITEM_KEY = itemCore.key;

/** Deze velden staan elders: in de boom, of als eigen attribuut. */
type ItemElsewhere = 'parentId' | 'depth' | 'code' | 'description' | 'ifcGuid';

// ── Begroting (IfcCostSchedule) ──

const schedule = attribute<CostSchedule>();

const scheduleCore = schedule('openaec::calc::schedule', {
  id: nodeId,
  status: required('status', choice({ DRAFT: 'draft', FINAL: 'final', REVISED: 'revised' }), 'DRAFT'),
  predefinedType: required('kind', choice({ BUDGET: 'budget', ESTIMATE: 'estimate', TENDER: 'tender' }), 'ESTIMATE'),
  currency: required('currency', text, 'EUR'),
  reportDate: optional('date', dateTime),
  directCostsOnly: optional('directCostsOnly', flag),
  priceCountry: optional('priceCountry', text),
  priceLibraries: optional('priceLibraries', list(text)),
});

const scheduleRates = schedule('openaec::calc::rates', {
  tarieven: optional('labourRates', dictionary('group', 'rate', real)),
});

/**
 * De drie percentages uit het oude opslagmodel. Calc rekent er niet mee en wat erin staat verschilt
 * per herkomst, dus de namen beloven niets: de opslagregels (`openaec::calc::markup`) gelden.
 */
const scheduleLegacyMarkups = schedule('openaec::calc::legacyMarkups', {
  uitvoeringskosten: defaulted('first', real, 0),
  algemeneKosten: defaulted('second', real, 0),
  winstRisico: defaulted('third', real, 0),
});

const scheduleDecimals = schedule('openaec::calc::decimals', {
  priceRounding: optional('prices', object<PriceRounding>('priceRounding', {
    line: required('line', integer, 2),
    unitPrice: required('unitPrice', integer, 2),
    total: required('total', integer, 2),
  })),
  measurementDecimals: optional('measurements', integer),
});

const scheduleVariants = schedule('openaec::calc::variants', {
  branches: optional('variants', list(object<Branch>('branch', {
    id: required('id', text, ''),
    name: required('name', text, ''),
    parentId: nullable('parent', text),
    color: optional('color', text),
  }))),
  branchesEnabled: optional('enabled', flag),
  activeBranchId: optional('active', text),
});

const scheduleChanges = schedule('openaec::calc::changeTracking', {
  changeTrackingSince: optional('since', dateTime),
  changeDisplayMode: optional('highlight', choiceOf('row', 'cell')),
});

const scheduleReport = schedule('openaec::calc::reportSettings', {
  reportLogoPreset: optional('logoSet', textAs<NonNullable<CostSchedule['reportLogoPreset']>>()),
  reportShowChanges: optional('showChanges', flag),
  reportChapterTotalsOnly: optional('chapterTotalsOnly', flag),
  reportShowVerrekenbaar: optional('showSettlement', flag),
  reportAmountsSubtotalsOnly: optional('amountsOnSubtotalsOnly', flag),
  reportHeaderHeightMm: optional('headerHeightMm', real),
  reportHeaderLineColor: optional('headerLineColor', text),
  reportSignatures: optional('signatures', object<ReportSignatures>('reportSignatures', {
    placeDate: required('showPlaceAndDate', flag, false),
    place: required('place', text, ''),
    prepared: required('showPreparedBy', flag, false),
    preparedBy: required('preparedBy', text, ''),
    approved: required('showApprovedBy', flag, false),
    approvedBy: required('approvedBy', text, ''),
    client: required('showClient', flag, false),
  })),
});

/** Staart zoals een ouder of vreemd bestand hem aanleverde; Calc rekent met de opslagregels zelf.
 *  `code` bestaat alleen tijdens de WpCalc-export (#219) en staat nooit in een project. */
const scheduleImportedMarkups = whole<CostSchedule>()('openaec::calc::importedMarkups', 'staartRows', list(object<Omit<StagartRow, 'code'>>('staartRow', {
  label: required('label', text, ''),
  percentage: nullable('percentage', real),
  loon: nullable('labour', real),
  materiaal: nullable('material', real),
  materieel: nullable('equipment', real),
  stelpost: nullable('provisional', real),
  onderaanneming: nullable('subcontract', real),
  bedrag: nullable('base', real),
  subtotaal: nullable('amount', real),
  totaal: nullable('runningTotal', real),
  itemtype: required('sourceType', integer, 0),
})));

const scheduleGaeb = whole<CostSchedule>()('openaec::calc::gaebSource', 'gaebSource', object<GaebSource>('gaebSource', {
  version: required('version', integerAs<1>(), 1),
  source: required('sourceXml', text, ''),
  fileName: optional('fileName', text),
  references: required('references', dictionary('item', 'reference', text), {}),
}));

const takeoffEntry = object<TakeoffEntry>('takeoffEntry', {
  fragmentId: required('id', text, ''),
  label: required('label', text, ''),
  modelId: required('model', reference('model'), ''),
  elementIds: defaulted('expressIds', list(integer), []),
  quantityKey: required('quantityKey', text, ''),
  volume: optional('volume', real),
  area: optional('area', real),
  length: optional('length', real),
  count: optional('count', real),
});

/** De modellen zelf zijn eigen knopen (`openaec::calc::takeoffModel`). */
const scheduleTakeoff = whole<CostSchedule>()('openaec::calc::takeoff', 'ifcTakeoff', object<Omit<IfcTakeoff, 'models'>>('takeoff', {
  entries: required('entries', list(takeoffEntry), []),
}, ['models']) as unknown as Codec<IfcTakeoff>);

/** De PDF's zelf zijn eigen knopen (`openaec::calc::pdfSource`). */
const schedulePdf = whole<CostSchedule>()('openaec::calc::pdfWorkspace', 'pdfWorkspace', object<Omit<PdfWorkspace, 'sources'>>('pdfWorkspace', {
  version: required('version', integerAs<1>(), 1),
  activeSourceId: nullable('active', reference('pdf')),
}, ['sources']) as unknown as Codec<PdfWorkspace>);

/** Offers from subcontractors or suppliers, compared with the estimate (#161). */
const scheduleOffers = whole<CostSchedule>()('openaec::calc::offers', 'offers', list(object<EstimateOffer>('offer', {
  id: required('id', text, ''),
  name: required('name', text, ''),
  chosen: optional('chosen', flag),
  lines: defaulted('lines', list(object<OfferLine>('offerLine', {
    code: required('code', text, ''),
    path: defaulted('chapterPath', text, ''),
    unit: defaulted('unit', text, ''),
    quantity: nullable('quantity', real),
    price: nullable('unitPrice', real),
  })), []),
})));

export const SCHEDULE_ATTRIBUTES = [
  scheduleCore, scheduleRates, scheduleLegacyMarkups, scheduleDecimals, scheduleVariants, scheduleChanges, scheduleReport,
  scheduleImportedMarkups, scheduleGaeb, scheduleTakeoff, schedulePdf, scheduleOffers,
] as const;
export const SCHEDULE_KEY = scheduleCore.key;

// ── Project (IfcProject) ──

const image = object<OfferteImage>('image', {
  id: required('id', text, ''),
  path: defaulted('file', text, ''),
  thumbnail: required('thumbnailDataUrl', text, ''),
  caption: optional('caption', text),
  widthMm: optional('widthMm', real),
});

const projectCore = schedule('openaec::calc::project', {
  projectName: required('name', text, ''),
  projectNumber: required('number', text, ''),
  client: required('client', text, ''),
  author: required('author', text, ''),
  country: optional('country', text),
  projectProperties: optional('keyFigures', list(object<ProjectProperty>('projectProperty', {
    id: required('id', text, ''),
    name: required('name', text, ''),
    value: nullable('value', real),
    unit: required('unit', text, ''),
    isDefault: optional('standard', flag),
  }))),
  projectInfo: optional('details', object<ProjectInfo>('projectInfo', {
    projectType: defaulted('projectType', text, ''),
    architect: defaulted('architect', text, ''),
    locatie: defaulted('location', text, ''),
    bouwmethode: defaulted('constructionMethod', text, ''),
    tekeningSoort: defaulted('drawingType', text, ''),
    renderImages: defaulted('renderings', list(image), []),
    projectFotos: defaulted('photos', list(image), []),
    aanhefType: defaulted('salutation', text, ''),
    aanhefNaam: defaulted('salutationName', text, ''),
  })),
});

const projectContract = whole<CostSchedule>()('openaec::calc::contract', 'contract', object<ContractInfo>('contract', {
  contractor: required('contractor', text, ''),
  contractNumber: required('number', text, ''),
  contractDate: optional('date', dateTime),
  contractSum: nullable('sum', real),
  retentionPercent: required('retentionPercentage', real, 0),
  advancePayment: required('advancePayment', real, 0),
  signContractor: optional('signatoryContractor', text),
  signClient: optional('signatoryClient', text),
  signPlace: optional('signingPlace', text),
  signBoxes: optional('printSigningBoxes', flag),
}));

// ── Uitvoering: termijnen, mijlpalen, meer- en minderwerk (#46) ──

const milestones = list(object<PaymentMilestone>('milestone', {
  id: required('id', text, ''),
  description: required('description', text, ''),
  percent: required('percentage', real, 0),
}));

/** Wat een vastgezette termijn van de begroting van die dag bewaart. */
const termLock = object<ExecutionLock>('termLock', {
  date: required('date', dateTime, ''),
  contractSum: required('contractSum', real, 0),
  retentionPercent: required('retentionPercentage', real, 0),
  advancePayment: required('advancePayment', real, 0),
  vatShare: required('vatShare', real, 0),
  vatPercent: optional('vatPercentage', real),
  estimated: optional('sumFromEstimate', flag),
  milestones: optional('milestones', milestones),
  rows: required('rows', list(object<ExecutionLockRow>('termLockRow', {
    kind: required('kind', choice<ExecutionLockRow['kind']>({ chapter: 'chapter', post: 'item' }), 'post'),
    id: required('item', reference('item'), ''),
    depth: required('depth', integer, 0),
    code: required('code', text, ''),
    description: required('description', text, ''),
    under: optional('chapter', reference('item')),
    unit: optional('unit', text),
    quantity: optional('quantity', real),
    price: optional('directUnitCost', real),
    amount: optional('directCosts', real),
    inContract: optional('inContract', flag),
  })), []),
  missing: required('missingItems', integer, 0),
  factor: optional('contractFactor', real),
  variations: optional('variationsTotal', real),
  excluded: optional('chaptersNotAgreed', list(reference('item'))),
  approved: optional('chaptersAgreed', list(reference('item'))),
  orders: optional('variationOrders', list(text)),
  orderValues: optional('variationOrderValues', list(object<OrderValue>('variationOrderValue', {
    id: required('variationOrder', text, ''),
    number: required('number', text, ''),
    description: required('description', text, ''),
    rowId: optional('item', reference('item')),
    amount: required('amount', real, 0),
    toDate: required('valueToDate', real, 0),
    rest: optional('remainingWork', real),
    keptQuantity: optional('remainingQuantity', real),
  }))),
  value: optional('workValue', object<NonNullable<ExecutionLock['value']>>('termLockValue', {
    toDate: required('toDate', real, 0),
    variationWork: required('variations', real, 0),
    dropped: optional('omittedWork', real),
  })),
});

const projectExecution = whole<CostSchedule>()('openaec::calc::execution', 'execution', object<ExecutionData>('execution', {
  terms: required('terms', list(object<ExecutionTerm>('executionTerm', {
    id: required('id', text, ''),
    number: optional('number', integer),
    description: required('description', text, ''),
    periodStart: optional('periodStart', dateTime),
    periodEnd: optional('periodEnd', dateTime),
    // Alleen wat er in deze termijn is uitgevoerd, niet het totaal tot dan toe.
    quantities: required('executedQuantities', dictionary('item', 'quantity', real), {}),
    lines: optional('measurements', dictionary('item', 'lines', list(measurementLine))),
    milestones: optional('reachedMilestones', list(text)),
    orderShares: optional('variationOrderShares', dictionary('variationOrder', 'share', real)),
    locked: optional('locked', termLock),
  })), []),
  milestones: optional('milestones', milestones),
  settleBy: optional('settledBy', choiceOf('milestones')),
  baseline: optional('contractBaseline', object<ContractBaseline>('contractBaseline', {
    date: required('date', dateTime, ''),
    contractSum: required('contractSum', real, 0),
    directTotal: required('directCosts', real, 0),
    posts: required('items', objectDictionary<ContractBaseline['posts'][string]>('item', 'contractBaselineItem', {
      quantity: required('quantity', real, 0),
      price: required('directUnitCost', real, 0),
      code: optional('code', text),
      description: optional('description', text),
      unit: optional('unit', text),
      under: optional('chapter', reference('item')),
    }), {}),
    chapters: optional('chapters', objectDictionary<NonNullable<ContractBaseline['chapters']>[string]>('item', 'contractBaselineChapter', {
      code: optional('code', text),
      description: optional('description', text),
      under: optional('chapter', reference('item')),
    })),
  })),
  variations: optional('variationOrders', list(object<VariationOrder>('variationOrder', {
    id: required('id', text, ''),
    number: required('number', text, ''),
    description: required('description', text, ''),
    chapterId: optional('chapter', reference('item')),
    amount: optional('amount', real),
    approvedOn: optional('agreedOn', dateTime),
    less: optional('omittedWork', flag as Codec<true>),
    droppedId: optional('omittedItem', reference('item')),
    worth: optional('omittedItemValue', real),
    droppedQuantity: optional('omittedQuantity', real),
    droppedOf: optional('omittedItemQuantity', real),
    extraOf: optional('extraItem', reference('item')),
    extraQuantity: optional('extraQuantity', real),
    prices: optional('agreedDirectUnitCosts', dictionary('item', 'directUnitCost', real)),
    direct: optional('agreedDirectCosts', real),
  }))),
}));

/** Velden van `CostSchedule` die bij het project horen en niet bij de begroting. */
export const PROJECT_ATTRIBUTES = [projectCore, projectContract, projectExecution] as const;

type ScheduleElsewhere = 'name' | 'description' | 'ifcGuid' | 'budgetExchange' | 'ifcx';

// ── Bestand ──

export type FileData = ProjectFile & { activeSheetId: string | null; layout: number };

const fileCore = attribute<FileData>()('openaec::calc::document', {
  layout: required('layout', integer, 1),
  version: required('formatVersion', text, ''),
  createdAt: required('createdAt', dateTime, ''),
  modifiedAt: required('modifiedAt', dateTime, ''),
  brandSlug: optional('brand', text),
  activeSheetId: nullable('activeSpreadsheet', reference('sheet')),
});

const filePriceArticles = whole<FileData>()('openaec::calc::priceArticles', 'resourceLibrary',
  list(object<Omit<ResourceLibraryItem, 'libraryPrice' | 'libraryDetails'>>('resourceLibrary', {
    id: required('id', text, ''),
    code: required('code', text, ''),
    description: required('description', text, ''),
    unit: required('unit', textAs<ResourceLibraryItem['unit']>(), 'st'),
    resourceType: required('kind', resourceKind, 'overig'),
    defaultUnitPrice: nullable('price', real),
    category: required('category', text, ''),
    catalogueId: optional('catalogue', text),
    catalogueVersion: optional('catalogueVersion', text),
    currency: optional('currency', text),
    source: optional('source', text),
    priceDate: optional('priceDate', dateTime),
    referenceUnitPrice: optional('referencePrice', real),
    originalUnit: optional('originalUnit', text),
    unitSupported: optional('unitSupported', flag),
    // Een eigen prijs, soort of eenheid hoort bij de computer, niet bij het bestand.
  }, ['libraryPrice', 'libraryDetails'])));

export const DOCUMENT_ATTRIBUTES = [fileCore, filePriceArticles] as const;

// ── Eigen knopen onder het project ──

/** Een knoop die precies één waarde draagt. */
const nodeValue = <T extends object>(key: string, codec: Codec<T>) => whole<{ value: T }>()(key, 'value', codec as Codec<NonNullable<T>>);

/** De regels van de momentopname zijn eigen knopen onder de knoop met dit attribuut. */
export type ExchangeHeader = Omit<BudgetExchangeSource, 'snapshot'>;
export const EXCHANGE_SOURCE = nodeValue('openaec::calc::exchangeSource', object<ExchangeHeader>('exchangeSource', {
  version: required('version', integerAs<1>(), 1),
  format: required('format', choiceOf('xpwe', 'xc4'), 'xpwe'),
  source: required('sourceXml', text, ''),
  fileName: required('fileName', text, ''),
  directCostsOnly: required('directCostsOnly', flag as Codec<true>, true),
  references: optional('references', dictionary('item', 'reference', text)),
  scheduleSnapshot: required('schedule', object<BudgetExchangeSource['scheduleSnapshot']>('exchangeSource.schedule', {
    name: required('name', text, ''),
    currency: required('currency', text, 'EUR'),
  }), { name: '', currency: 'EUR' }),
}, ['snapshot']));

/** Een logo kan via MCP als kale base64 binnenkomen; in het bestand is het altijd een data-URL. */
const logo: Codec<string> = { ...text, write: (v) => (typeof v === 'string' && v && !v.startsWith('data:') ? `data:image/png;base64,${v}` : v) };

export const COMPANY = nodeValue('openaec::calc::company', object<CompanyInfo>('company', {
  name: required('name', text, ''),
  postalAddress: defaulted('postalAddress', text, ''),
  postalCode: optional('postalCode', text),
  postalCity: defaulted('postalCity', text, ''),
  visitAddress: defaulted('visitAddress', text, ''),
  visitCity: defaulted('visitCity', text, ''),
  phone: defaulted('phone', text, ''),
  fax: defaulted('fax', text, ''),
  email: defaulted('email', text, ''),
  logoLeft: defaulted('logoLeftDataUrl', logo, ''),
  logoRight: defaulted('logoRightDataUrl', logo, ''),
}));

const border = object<CellBorder>('cellBorder', {
  style: required('style', choiceOf('none', 'solid', 'dashed'), 'none'),
  width: required('width', integerAs<CellBorder['width']>(), 1),
  color: required('color', text, ''),
});

/** Rijkleuren op het zichtbare rijnummer, zoals in een celnaam; Calc telt intern vanaf 0. */
const rowColors: Codec<Record<string, string>> = {
  description: { dataType: 'Array', arrayRestrictions: { value: { dataType: 'Object', objectRestrictions: { values: {
    row: { dataType: 'Integer' }, color: { dataType: 'String' },
  } } } } },
  write: (v) => Object.entries(v).filter(([row, color]) => /^\d+$/.test(row) && typeof color === 'string').map(([row, color]) => ({ row: Number(row) + 1, color })),
  read: (raw) => (Array.isArray(raw)
    ? Object.fromEntries(raw.filter((e) => Number.isInteger(e?.row) && typeof e.color === 'string').map((e) => [String(e.row - 1), e.color]))
    : undefined),
};

export const SPREADSHEET = nodeValue('openaec::calc::spreadsheet', object<SubSheet>('spreadsheet', {
  id: required('id', text, ''),
  name: required('name', text, ''),
  columns: required('columns', integer, 10),
  rows: required('rows', integer, 50),
  cells: required('cells', objectDictionary<SubSheetCell>('cell', 'spreadsheet.cell', {
    value: required('value', text, ''),
    computed: optional('result', real),
    format: optional('format', choiceOf('auto', 'number', 'currency', 'percentage', 'text')),
    bold: optional('bold', flag),
    italic: optional('italic', flag),
    align: optional('align', choiceOf('left', 'center', 'right')),
    decimals: optional('decimals', integer),
    fontSize: optional('fontSize', real),
    borders: optional('borders', object<CellBorders>('cellBorders', {
      top: optional('top', border), right: optional('right', border), bottom: optional('bottom', border), left: optional('left', border),
    })),
  }), {}),
  rowColors: optional('rowColors', rowColors as Codec<NonNullable<SubSheet['rowColors']>>),
  columnWidths: optional('columnWidths', dictionary('column', 'width', real)),
  zoomLevel: optional('zoom', real),
}));

const pdfMeasurement = object<SavedPdfMeasurement>('pdfMeasurement', {
  id: required('id', text, ''),
  label: required('label', text, ''),
  type: required('kind', choiceOf('length', 'area', 'count'), 'length'),
  page: required('page', integer, 1),
  value: required('value', real, 0),
  points: required('points', list(object<PdfPoint>('pdfPoint', { x: required('x', real, 0), y: required('y', real, 0) })), []),
  mmPerPoint: nullable('mmPerPoint', real),
  origin: required('origin', choiceOf('open-calc-studio', 'open-pdf-studio'), 'open-calc-studio'),
  annotationId: optional('annotation', text),
  originalAnnotation: optional('originalAnnotation', anything),
  sourceVerified: optional('verified', flag),
  shapeIds: optional('shapes', list(text)),
});

export const PDF_SOURCE = nodeValue('openaec::calc::pdfSource', object<PdfSource>('pdfSource', {
  id: required('id', text, ''),
  fileName: required('fileName', text, ''),
  dataBase64: required('dataBase64', text, ''),
  dxf: optional('dxfFrame', object<DxfFrame>('dxfFrame', { left: required('left', real, 0), top: required('top', real, 0), width: required('width', real, 0), height: required('height', real, 0) })),
  pageScales: required('pageScales', dictionary('page', 'mmPerPoint', real), {}),
  measurements: required('measurements', list(pdfMeasurement), []),
  revision: optional('revision', object<NonNullable<PdfSource['revision']>>('pdfSource.revision', {
    label: required('label', text, ''),
    previousSourceId: optional('previous', reference('pdf')),
    importedAt: required('importedAt', dateTime, ''),
  })),
}));

const takeoffQuantity = object<TakeoffQuantity>('takeoffQuantity', {
  key: required('key', text, ''),
  label: required('label', text, ''),
  kind: required('kind', choiceOf('volume', 'area', 'length', 'count'), 'count'),
  value: required('value', real, 0),
  unit: required('unit', text, ''),
});

export const TAKEOFF_MODEL = nodeValue('openaec::calc::takeoffModel', object<TakeoffModel>('takeoffModel', {
  id: required('id', text, ''),
  fileName: required('fileName', text, ''),
  elements: required('elements', list(object<TakeoffElement>('takeoffElement', {
    id: required('id', text, ''),
    expressId: required('expressId', integer, 0),
    globalId: required('globalId', text, ''),
    name: required('name', text, ''),
    type: required('class', text, ''),
    quantities: required('quantities', list(takeoffQuantity), []),
  })), []),
  revision: optional('revision', object<NonNullable<TakeoffModel['revision']>>('takeoffModel.revision', {
    label: required('label', text, ''),
    previousModelId: optional('previous', reference('model')),
    importedAt: required('importedAt', dateTime, ''),
  })),
}));

const quotationItem = object<OfferteSectionItem>('quotationItem', {
  id: required('id', text, ''),
  onderdeel: required('part', text, ''),
  omschrijving: required('description', text, ''),
  afbeeldingPath: nullable('imageFile', text),
  linkedCostItemId: nullable('costItem', reference('item')),
  properties: required('properties', list(object<OfferteProperty>('quotationProperty', {
    id: required('id', text, ''),
    name: required('name', text, ''),
    value: required('value', text, ''),
    unit: optional('unit', text),
  })), []),
  layers: required('layers', list(object<OfferteMaterialLayer>('quotationLayer', {
    id: required('id', text, ''),
    material: required('material', text, ''),
    thickness: nullable('thicknessMm', real),
    function: required('function', choice({
      constructie: 'structure', isolatie: 'insulation', beplating: 'cladding', afwerking: 'finish', folie: 'membrane', overig: 'other',
    }), 'overig'),
    rcValue: nullable('thermalResistance', real),
  })), []),
  priceOverride: nullable('priceOverride', real),
  pricePerUnit: nullable('pricePerUnit', real),
  priceUnit: nullable('priceUnit', text),
  isSelected: required('selected', flag, false),
  afbeeldingen: required('images', list(image), []),
  subItems: required('subItems', list(text), []),
});

export const QUOTATION = nodeValue('openaec::calc::quotation', object<OfferteDocument>('quotation', {
  id: required('id', text, ''),
  type: required('kind', choice({ particulier: 'private', raw: 'rawStandard', eenvoudig: 'simple' }), 'eenvoudig'),
  offerteNummer: required('number', text, ''),
  offerteDatum: defaulted('date', dateTime, ''),
  geldigheid: required('validityDays', real, 0),
  geadresseerde: required('recipient', object<OfferteGeadresseerde>('quotation.recipient', {
    naam: required('name', text, ''),
    adres: required('address', text, ''),
    postcode: required('postalCode', text, ''),
    plaats: required('city', text, ''),
  }), { naam: '', adres: '', postcode: '', plaats: '' }),
  begeleidendSchrijven: required('coverLetter', text, ''),
  secties: required('sections', list(object<OfferteSection>('quotationSection', {
    id: required('id', text, ''),
    titel: required('title', text, ''),
    type: required('kind', choice({
      technisch: 'technical', opties: 'options', opdrachtgever: 'client', betalingstermijnen: 'paymentTerms',
      garanties: 'guarantees', vrij: 'free', meerwerk: 'additionalWork',
    }), 'vrij'),
    linkedChapterId: nullable('chapter', reference('item')),
    begeleidendeTekst: required('text', text, ''),
    items: required('items', list(quotationItem), []),
  })), []),
  betalingstermijnen: required('paymentTerms', list(object<BetalingsTermijn>('paymentTerm', {
    id: required('id', text, ''),
    beschrijving: required('description', text, ''),
    percentage: required('percentage', real, 0),
    toelichting: required('notes', text, ''),
  })), []),
  garanties: required('guarantees', list(object<Garantie>('guarantee', {
    id: required('id', text, ''),
    onderdeel: required('part', text, ''),
    termijn: required('term', text, ''),
    toelichting: required('notes', text, ''),
    linkedCostItemIds: required('costItems', list(reference('item')), []),
  })), []),
  voorwaarden: required('conditions', text, ''),
  ondertekening: required('signatories', list(object<Ondertekenaar>('signatory', {
    naam: required('name', text, ''),
    functie: required('role', text, ''),
    email: required('email', text, ''),
    telefoon: required('phone', text, ''),
  })), []),
}));

/** De begroting en offerte van de momentopname zijn eigen knopen onder de knoop met dit attribuut. */
export type SnapshotHeader = Omit<ProjectSnapshot, 'schedule' | 'items' | 'offerte'>;
export const SNAPSHOT = nodeValue('openaec::calc::snapshot', object<SnapshotHeader>('snapshot', {
  id: required('id', text, ''),
  label: required('label', text, ''),
  timestamp: required('timestamp', dateTime, ''),
  type: required('kind', choice({ verstuurd: 'sent', concept: 'draft', definitief: 'final', gewijzigd: 'changed' }), 'concept'),
  notitie: required('notes', text, ''),
  totaalExclBtw: required('totalExclVat', real, 0),
}, ['schedule', 'items', 'offerte']));

// ── Afgeleide gegevens voor andere tools ──

/** Totalen van de gekozen variant. Calc schrijft ze voor andere tools en rekent ze bij openen zelf uit. */
export const TOTALS_KEY = 'openaec::calc::totals';
const totals: ValueDescription = { dataType: 'Object', objectRestrictions: { values: {
  directCosts: { dataType: 'Real' }, totalExclVat: { dataType: 'Real' }, vat: { dataType: 'Real' }, totalInclVat: { dataType: 'Real' },
} } };

/** Koppelsleutel van een project of regel (IFC GlobalId), gelijk aan die in de IFC-export. */
export const IFC_GUID_KEY = 'openaec::calc::ifcGuid';
/** Officiële IFC-eigenschappen, gelijk aan `prop@v5a` van buildingSMART. */
export const NAME_KEY = 'bsi::ifc::prop::Name';
export const DESCRIPTION_KEY = 'bsi::ifc::prop::Description';

/** De definities zoals ze in `parts/open-calc-studio.ifcx` komen: alleen de namen die van Calc zijn. */
export function calcSchemas(): Record<string, { value: ValueDescription }> {
  const attributes: { key: string; description: ValueDescription }[] = [
    ...ITEM_ATTRIBUTES, ...SCHEDULE_ATTRIBUTES, ...PROJECT_ATTRIBUTES, ...DOCUMENT_ATTRIBUTES,
    EXCHANGE_SOURCE, COMPANY, SPREADSHEET, PDF_SOURCE, TAKEOFF_MODEL, QUOTATION, SNAPSHOT,
    { key: TOTALS_KEY, description: totals },
    { key: IFC_GUID_KEY, description: { dataType: 'String' } },
  ];
  const schemas = Object.fromEntries(attributes.filter(({ key }) => key.startsWith('openaec::calc::')).map(({ key, description }) => [key, { value: structuredClone(description) }] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1)));
  schemas[PRICE_KEY].value.objectRestrictions!.values.sumOfUnitPrices = { dataType: 'Real', optional: true };
  const lines = schemas[MEASUREMENTS_KEY].value.objectRestrictions!.values.lines;
  // Uitkomst van een meetregel, voor andere tools; Calc rekent hem zelf opnieuw uit.
  lines.arrayRestrictions!.value.objectRestrictions!.values.result = { dataType: 'Real', optional: true };
  return schemas;
}

// ── Volledigheid ──

type KeysOf<A> = A extends readonly (infer E)[] ? (E extends { fields: infer F } ? keyof F : never) : never;
/** Compileert niet als er een veld is zonder plek in het schema; de fout noemt het veld. */
type Complete<Missing extends never> = Missing;
export type CheckItem = Complete<Exclude<keyof CostItem, KeysOf<typeof ITEM_ATTRIBUTES> | ItemElsewhere>>;
export type CheckSchedule = Complete<Exclude<keyof CostSchedule, KeysOf<typeof SCHEDULE_ATTRIBUTES> | KeysOf<typeof PROJECT_ATTRIBUTES> | ScheduleElsewhere>>;
export type CheckFile = Complete<Exclude<keyof ProjectFile,
  KeysOf<typeof DOCUMENT_ATTRIBUTES> | 'schedule' | 'items' | 'companyInfo' | 'subSheets' | 'spreadsheets' | 'offerte' | 'snapshots' | 'ifcxSource'>>;
