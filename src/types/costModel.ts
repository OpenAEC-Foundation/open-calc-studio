export type CostUnit = 'st' | 'm' | 'm²' | 'm³' | 'kg' | 'ton' | 'uur' | 'dgn' | 'km' | 'keer' | 'ls' | 'week' | 'mnd' | 'post' | '%' | 'pm';

export type RowType =
  | 'chapter'           // Hoofdstuk/Paragraaf (groen)
  | 'begrotingspost'    // Bestekspost (ih)
  | 'bewakingspost'     // Bewakingspost (cb) - bruin
  | 'regel'             // Middel/resource (cn) - geel
  | 'tekstregel'        // Tekstregel/opmerking (opm) - werkomschrijving/certificering
  | 'witregel'          // Witomschrijving - meerdere regels, alleen description
  | 'staart_ukk' | 'staart_ak' | 'staart_wr' | 'staart_afronding'
  | 'staart_ak_oa' | 'staart_abk' | 'staart_garanties' | 'staart_wvpm' | 'staart_risico' | 'staart_winst' | 'staart_verzekering' | 'staart_btw' | 'staart_btw_laag';

export type ResourceType = 'onderaannemer' | 'materieel' | 'materiaal' | 'arbeid' | 'overig';

/** Runtime boundary validation for API consumers; file-format row names are stable. */
export const COST_ROW_TYPES: readonly RowType[] = ['chapter', 'begrotingspost', 'bewakingspost', 'regel', 'tekstregel', 'witregel',
  'staart_ukk', 'staart_ak', 'staart_wr', 'staart_afronding', 'staart_ak_oa', 'staart_abk', 'staart_garanties',
  'staart_wvpm', 'staart_risico', 'staart_winst', 'staart_verzekering', 'staart_btw', 'staart_btw_laag'];

/** RAW verrekenbaarheid: V=verrekenbaar, A=aanbod(vast), N=niet verrekenbaar */
export type Verrekenbaarheid = 'V' | 'A' | 'N' | 'F' | null;

export interface CostItem {
  id: string;
  parentId: string | null;
  sortOrder: number;
  code: string;
  description: string;
  unit: CostUnit;
  quantity: number | null;
  /**
   * Alleen 'regel': het aantal per eenheid van de post (#233), bv. 0,6 m²
   * bekisting per m¹ balk. De calculator zet het aantal dan op verhouding ×
   * aantal van de post. Zelf een ander aantal invullen, een koppeling of een
   * andere post haalt de verhouding weg. Leeg = een vast aantal.
   */
  quantityPerParent?: number;
  materialPrice: number | null;
  laborPrice: number | null;
  unitPrice: number;
  total: number;
  isCollapsed: boolean;
  depth: number;
  notes: string;
  ifcGuid: string;
  rowType: RowType;
  staartPercentage: number | null;
  nr: string;

  /** Per-row breakdown for staart_* items, populated by recalculateItems() */
  staartItemBreakdown?: StaartItemBreakdown;

  /**
   * Tekstopmaak van een tekst- of witregel. Geldt voor de hele regel — geen
   * opmaak binnen een woord, want de omschrijving is platte tekst die ook in
   * de rapporten en exports terechtkomt.
   *
   * undefined = geen opmaak; zo blijven bestaande bestanden ongewijzigd.
   */
  textBold?: boolean;
  textItalic?: boolean;
  textUnderline?: boolean;
  /** Uitlijning binnen de omschrijvingkolom. undefined = links. */
  textAlign?: 'left' | 'center' | 'right';
  /** Puntgrootte; undefined = de gewone rijgrootte. */
  textSize?: number | null;

  /**
   * Rekenbasis van een percentage-staartregel:
   * - 'cumulatief' (default, undefined): over het opgehoogde bedrag t/m de
   *   vorige staartregel (cascade, WPCalc-stijl).
   * - 'kostprijs': vlak over de directe kosten (BasCalc-stijl — 6/9/4% zijn
   *   dan alle drie over hetzelfde kostprijsbedrag).
   * Uitzondering: staart_ak_oa rekent standaard (undefined) alleen over de
   * onderaanneming; 'cumulatief' telt daar de opslagen erboven bij op.
   */
  staartBasis?: 'cumulatief' | 'kostprijs' | null;

  /**
   * Alleen op staart_afronding: sluit de aanneemsom exact op dit doelbedrag
   * (afronding = doel − som van kostprijs en opslagen), zoals de vaste
   * afrondingspost in BasCalc. null/undefined = automatisch afronden.
   */
  staartDoelbedrag?: number | null;

  /**
   * Alleen op staart_afronding: handmatig in het grid ingevuld
   * afrondingsbedrag (vaste sluitpost). Heeft voorrang op
   * staartDoelbedrag; null/undefined = automatisch afronden.
   */
  staartVastBedrag?: number | null;

  /**
   * Alleen op staart_afronding: stap voor het automatisch afronden van het
   * totaal excl. btw (bv. 10 = op tientallen). undefined/0 = niet afronden.
   */
  staartAfrondingStap?: number | null;

  /**
   * Alleen op staart_btw_laag: de grondslag (bedrag excl. btw) waarover het
   * lage tarief rekent. Het hoge tarief (staart_btw) rekent automatisch over
   * de rest van het excl-eindbedrag. null/undefined/0 = geen laag-belast deel.
   * Wanneer onderdelen als laag-belast zijn gemarkeerd (zie btwTarief), wordt
   * de grondslag daaruit berekend en is dit veld niet in gebruik.
   */
  staartBtwBasis?: number | null;

  /**
   * Btw-tarief van dit onderdeel (hoofdstuk, post of regel). Kinderen erven
   * het tarief van hun ouder; undefined/null = erven (default hoog). De
   * laag-grondslag = (laag-belaste directe kosten / totale directe kosten)
   * × excl-eindbedrag — opslagen en afronding tellen dus pro rata mee.
   */
  btwTarief?: 'hoog' | 'laag' | null;

  // Normberekening (alleen voor 'regel' rijen)
  normQuantity: number | null;
  normFactor: number | null;
  normDivisor: number | null;
  normUnitPrice: number | null;
  /**
   * Opslagregel (alleen 'regel'): de norm is een percentage als fractie en
   * prijs/middel volgt de som van de voorgaande onderdelen van de post, per
   * eenheid van de post. 'running' = alle voorgaande onderdelen (FIEBDC `%`,
   * zoals medios auxiliares en costes indirectos), 'labour' = alleen de
   * arbeid daarin (TCQ "despeses auxiliars"). De calculator rekent
   * prijs/middel elke keer opnieuw uit, zodat de opslag meebeweegt met een
   * gewijzigde prijs. 'subtotal' = als 'running', maar de som afgerond als
   * eenheidsprijs: de directe kosten van de post, waarover FIEBDC de
   * indirecte kosten (CI) rekent. Leeg = gewone regel (vaste prijs/middel).
   */
  percentageBase?: 'running' | 'labour' | 'subtotal' | null;

  // Middelclassificatie (alleen voor 'regel' rijen)
  resourceType: ResourceType | null;
  resourceLibraryId: string | null;
  /** Self-contained, immutable source record for the last applied catalogue price. */
  priceOrigin?: PriceOrigin;

  // Tariefgroep (A/B/C) voor loonberekening
  tariefGroep: 'A' | 'B' | 'C' | null;
  /**
   * Eigen uurloon van deze regel (#173). Gaat boven het tarief van de groep:
   * loon = norm ÷ capaciteit × eigen uurloon. Leeg = het groepstarief geldt.
   * Bijvoorbeeld een WP-Calc-regel met een eigen tarief, of een uurloon dat je
   * zelf in de cel Tar. typt.
   */
  labourRate?: number | null;

  // RAW verrekenbaarheid
  verrekenbaar: Verrekenbaarheid;

  // Excel-link voor hoeveelheid
  excelLink?: ExcelLink | null;

  // Branch (variant) — null/'main' = shown in all variants
  branchId?: string | null;

  // Hoeveelheid-link: pick waarde uit spreadsheet / PDF meting / IFC quantity
  quantityLink?: QuantityLink | null;
  /** Saved source metadata, so a missing source remains identifiable. */
  quantityOrigin?: import('../services/quantity/quantityOrigin').QuantityOrigin;

  /**
   * Meetregels (afmetingenstaat, #96): heeft een (bewakings)post ze, dan is
   * zijn hoeveelheid de som ervan. Zie services/measurement/measurementLines.
   */
  measurementLines?: MeasurementLine[];

  /**
   * Meetregels ingeklapt tot één samenvattingsregel. Alleen weergave: de
   * middelen onder de post blijven zichtbaar (dat is `isCollapsed`).
   */
  measurementLinesCollapsed?: boolean;

  /**
   * Eigen kolommen in het tabelletje van deze post (#139), na Hoogte, in
   * deze volgorde. Een ingevuld vak telt mee in de vermenigvuldiging, net
   * als lengte en breedte. Zie services/measurement/measurementLines.
   */
  measurementColumns?: MeasurementColumn[];

  /**
   * Wijzigingshistorie van deze regel: per veldwijziging de oude/nieuwe waarde,
   * wanneer en door welke Windows-gebruiker. Optioneel — oudere bestanden en
   * verse regels hebben (nog) geen historie. Zie services/history/itemHistory.
   */
  history?: FieldChange[];

  /** Gedeelde werkzaamheden uit een IFCX-bestand waar deze regel over gaat (#232). Zie services/ifcx/work. */
  workReferences?: WorkReference[];
}

/** Verwijzing naar een werk; zonder `elements` gaat ze over het hele werk. */
export interface WorkReference {
  work: string;
  elements?: string[];
}

/** Een knoop met `openaec::work` uit een gelezen IFCX-bestand, zoals hij daar staat. */
export interface SharedWork {
  path: string;
  attributes: Record<string, unknown>;
}

/** Maatvakken van een meetregel. */
export type MeasurementField = 'count' | 'length' | 'width' | 'height';

/**
 * Sleutel van een eigen kolom (#139). Dezelfde letter staat voor de kolom in
 * een regelformule, na a–d: `a*b*c+e`.
 */
export type MeasurementColumnKey = 'e' | 'f' | 'g' | 'h';

/** Eigen kolom van een post (#139): "verliesfactor", "stuks per m". */
export interface MeasurementColumn {
  key: MeasurementColumnKey;
  name: string;
}

/** Een getalvak van een meetregel: een vaste maat of een eigen kolom. */
export type MeasurementCell = MeasurementField | MeasurementColumnKey;

/**
 * Eén meetregel onder een post: aantal × lengte × breedte × hoogte. Een leeg
 * vak telt niet mee (factor 1); een regel met alleen lege vakken is 0. Een
 * negatief aantal is een aftrekpost (bv. sparingen).
 *
 * Opzet met #45 (Measurement Book) in gedachten: de id blijft vast als regels
 * verschuiven, zodat een latere verwijzing heel blijft, en `formulas` bewaart
 * wat de gebruiker typte als dat een formule was.
 */
export interface MeasurementLine {
  id: string;
  description: string;
  count: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
  /** Getallen in de eigen kolommen van de post (#139); een lege kolom staat er niet in. */
  extra?: Partial<Record<MeasurementColumnKey, number>>;
  /** Ingevoerde formule per vak ("=10*3"); het getal ernaast is de uitkomst. */
  formulas?: Partial<Record<MeasurementCell, string>>;
  /**
   * Regelformule (#45, BC3 regeltype 3): de regel levert deze rekensom op in
   * plaats van het product van de vakken, met a = aantal, b = lengte,
   * c = breedte, d = hoogte en p = π ("a*b*c/2"). Bewaard met een punt als
   * decimaalteken (zie normalizeLineExpression). In BC3 geldt een formule
   * ook voor de regels eronder; hier staat hij op elke regel waarvoor hij
   * geldt.
   */
  expression?: string;
  /**
   * Tussentotaalregel (BC3 type 1 en 2): toont de som sinds het vorige
   * tussentotaal ('partial') of vanaf het begin ('cumulative'). Telt zelf
   * niet mee in de hoeveelheid.
   */
  subtotal?: 'partial' | 'cumulative';
  /**
   * Toeslagregel (#198), zoals zaagverlies: dit percentage van de som van de
   * gewone regels erboven. Het aantal is dan het percentage als factor (0,1)
   * en de lengte die som, allebei bijgehouden door `applySurcharges`; zo
   * leest een BC3-programma of een oudere versie een gewone regel.
   */
  surcharge?: number;
  /**
   * Bron van één vak van deze regel (#161): een PDF-meting, een IFC-hoeveelheid
   * of een cel van een werkblad. Het getal staat gewoon in dat vak, zodat
   * rekenen, exporteren en oudere versies er niets van hoeven te weten; de
   * koppeling houdt het bij als de bron verandert. Weg is de bron, dan blijft
   * het laatste getal staan.
   */
  link?: MeasurementLineLink;
}

/**
 * Koppeling van een vak van een meetregel aan een tekening of werkblad (#161):
 * de velden van `QuantityLink` in één vorm, plus het vak. Plat en niet als
 * unie, zodat het schema van de MCP-acties niet dieper wordt dan TypeScript
 * kan vergelijken.
 */
export interface MeasurementLineLink {
  source: QuantityLink['source'];
  field: MeasurementField;
  sheetId?: string;
  cellRef?: string;
  measurementId?: string;
  kind?: Extract<QuantityLink, { source: 'pdf' }>['kind'];
  fragmentId?: string;
  quantity?: Extract<QuantityLink, { source: 'ifc' }>['quantity'];
}

/** Eén vastgelegde veldwijziging op een CostItem (zie itemHistory.ts). */
export interface FieldChange {
  /** veldnaam, bv. 'quantity', 'description', 'materialPrice' */
  field: string;
  /** waarde vóór de wijziging */
  oldValue: string | number | boolean | null;
  /** waarde ná de wijziging */
  newValue: string | number | boolean | null;
  /** ISO-datumtijd van de wijziging */
  timestamp: string;
  /** Windows-gebruikersnaam die de wijziging deed */
  user: string;
}

/** Link a CostItem's quantity field to a value from another tab */
export type QuantityLink =
  | { source: 'spreadsheet'; sheetId: string; cellRef: string }
  | { source: 'pdf'; measurementId: string; kind: 'length' | 'area' | 'sum-length' | 'sum-area' }
  | { source: 'ifc'; fragmentId: string; quantity: 'volume' | 'area' | 'length' | 'count' };

export interface ExcelLink {
  filePath: string;
  sheet: string;
  cell: string;
}

/**
 * Aantal decimalen per rekenstap, zoals FIEBDC-3 ze in ~K vastlegt. Alleen
 * de stappen binnen een post; hoeveelheden worden nooit afgerond.
 */
export interface PriceRounding {
  /** Elke regel per eenheid van de post: norm × prijs (FIEBDC DI). */
  line: number;
  /** Eenheidsprijs van de post: som van de regels (FIEBDC DP, oudere versies DUO). */
  unitPrice: number;
  /** Posttotaal: aantal × eenheidsprijs (FIEBDC DM). */
  total: number;
}

export interface CostSchedule {
  /** Explicit direct-cost exchange: do not synthesize Dutch staart on load. */
  directCostsOnly?: boolean;
  budgetExchange?: import('../services/exchange/types').BudgetExchangeSource;
  /** GAEB X83 the estimate was imported from: the template for the X84 bid (#197). */
  gaebSource?: import('../services/export/gaebX84Exporter').GaebSource;
  /** Embedded PDFs, calibrated geometry and external measurement provenance. */
  pdfWorkspace?: import('./pdfWorkspace').PdfWorkspace;
  ifcTakeoff?: import('../services/ifc/ifcTakeoff').IfcTakeoff;
  /** Wat in het gelezen IFCX-bestand stond en Calc bewaart zonder er zelf mee te werken (#232). */
  ifcx?: {
    works?: SharedWork[];
    /** Het bestand noemt de schemaversie ook in de kop; dan blijft dat zo. */
    schemaInHeader?: boolean;
  };
  id: string;
  name: string;
  description: string;
  status: 'DRAFT' | 'FINAL' | 'REVISED';
  predefinedType: 'BUDGET' | 'ESTIMATE' | 'TENDER';
  currency: string;
  /** Country of the built-in price library (ISO 3166-1 alpha-2, issue #93). Unset: NL. */
  priceCountry?: string;
  /**
   * Country where the project is built (ISO 3166-1 alpha-2, issue #115).
   * Choosing it proposes the price library, currency and tax rows; each can
   * still be changed on its own. Unset (old files): no country.
   */
  country?: string;
  /** Price libraries the estimate uses, in order: `country` and `own:<catalogue ID>` (issue #104). Unset: ['country']. */
  priceLibraries?: string[];
  projectName: string;
  projectNumber: string;
  client: string;
  author: string;
  reportDate?: string;  // ISO YYYY-MM-DD, default today (used in PDF header)
  ifcGuid: string;
  uitvoeringskosten: number;
  algemeneKosten: number;
  winstRisico: number;
  tarieven?: Record<string, number>;  // e.g. { A: 64, B: 43, C: 82, D: 88 }
  staartRows?: StagartRow[];          // imported staart breakdown
  projectProperties?: ProjectProperty[];  // building metrics (Bruto inhoud, BVO, etc.)
  projectInfo?: ProjectInfo;               // v2: project metadata for offerte
  /** Contract for settlement during construction (issue #46). Unset: no contract entered. */
  contract?: ContractInfo;
  branches?: Branch[];                     // Budget variants (git-like tree)
  branchesEnabled?: boolean;               // Toggle to show Branch column in grid
  activeBranchId?: string;                 // Currently selected branch for filtering
  reportLogoPreset?: 'bouw1' | 'custom';  // Which logo set to use in PDF reports (default: 'bouw1')
  /**
   * Wijzigingen-bijhouden ("track changes"): ISO-tijdstip vanaf wanneer
   * regelwijzigingen visueel gemarkeerd worden in de grid. null/undefined = uit.
   * Een regel kleurt als ze een history-entry heeft met timestamp >= deze waarde.
   */
  changeTrackingSince?: string | null;
  /**
   * Hoe gewijzigde regels gemarkeerd worden: 'row' = hele regel kleuren
   * (default), 'cell' = alleen de gewijzigde cel(len).
   */
  changeDisplayMode?: 'row' | 'cell';
  /** Toon wijzigingsmarkeringen ook in de rapportage-PDF. Default false. */
  reportShowChanges?: boolean;
  /**
   * Rapportage: toon alleen het subtotaal per hoofdstuk — posten, regels en
   * opmerkingen worden weggelaten; de staart blijft staan. Default false.
   */
  reportChapterTotalsOnly?: boolean;
  /**
   * Rapportage: toon de verrekenbaar-kolom (S/Verr., 'V') in tabelrapporten.
   * undefined = tonen (bestaand gedrag); false = kolom weglaten.
   */
  reportShowVerrekenbaar?: boolean;
  /**
   * Hoofdaanneming: toon alleen subtotaal-bedragen — individuele
   * regelbedragen (eh.prijs/bedrag) blijven leeg, hoeveelheden zichtbaar.
   */
  reportAmountsSubtotalsOnly?: boolean;
  /**
   * Afronding van prijzen per begroting (FIEBDC-3 ~K, #83). Ontbreekt hij,
   * dan rekent de app onafgerond, zoals altijd. Staat hij er, dan rondt een
   * post met regels elke regel per eenheid af, daarna de eenheidsprijs en
   * dan aantal × eenheidsprijs. Zie `services/calculation/priceRounding.ts`.
   */
  priceRounding?: PriceRounding | null;
  /**
   * Decimalen van de afmetingenstaat (#139): elke berekende regeluitkomst en
   * de som worden half-up op zoveel decimalen afgerond (FIEBDC-3 DS in ~K).
   * Een los getypt getal blijft zoals getypt. 0 tot 6; ontbreekt hij, dan 3,
   * zoals altijd. Zie `services/measurement/measurementLines.ts`.
   */
  measurementDecimals?: number;
  /**
   * Offers from subcontractors or suppliers, compared with the estimate in the
   * review centre (#161). See `services/review/offerComparison.ts`.
   */
  offers?: EstimateOffer[];
  /**
   * Hoogte van de rapportkoptekst in mm (= positie van de accentlijn vanaf
   * de bovenrand). Het logo schaalt mee. undefined = automatisch
   * (10 mm met logo, 8 mm zonder).
   */
  reportHeaderHeightMm?: number;
  /** Kleur van de koptekst-accentlijn als hex ("#D97706"). undefined = amber. */
  reportHeaderLineColor?: string;
  /**
   * Plaats, datum en handtekeningen onder het Resumen (#161). undefined =
   * de standaard: plaats en datum plus "Opgesteld door" de auteur
   * (`DEFAULT_REPORT_SIGNATURES` in services/report/projectDocumentViews.ts).
   */
  reportSignatures?: ReportSignatures;
}

/** Ondertekening onder een projectdocument (#161): wat er staat en met welke namen. */
export interface ReportSignatures {
  /** Regel "In {plaats}, op {datum}" (datum = rapportdatum of vandaag). */
  placeDate: boolean;
  /** Plaats; leeg = een stippellijn om in te vullen. */
  place: string;
  /** Handtekening "Opgesteld door". */
  prepared: boolean;
  /** Naam onder "Opgesteld door"; leeg = de auteur van de begroting. */
  preparedBy: string;
  /** Handtekening "Goedgekeurd door". */
  approved: boolean;
  approvedBy: string;
  /** Handtekening van de opdrachtgever; de naam is de opdrachtgever van het project. */
  client: boolean;
}

/** One priced line of an offer, as read from the offer file (#161). */
export interface OfferLine {
  code: string;
  /** Chapter codes from the top, joined with "/"; tells apart items with the same code. */
  path: string;
  unit: string;
  quantity: number | null;
  /** Unit price; null when the offer gives none. */
  price: number | null;
}

/** An offer from a subcontractor or supplier (#161). `chosen`: the offer picked for the work. */
export interface EstimateOffer {
  id: string;
  name: string;
  chosen?: boolean;
  lines: OfferLine[];
}

/** Budget variant branch — forms a tree via parentId */
export interface Branch {
  id: string;
  name: string;
  parentId: string | null;   // null = root (main)
  color?: string;            // optional color for UI
}

export interface StagartRow {
  label: string;
  percentage: number | null;
  loon: number | null;
  materiaal: number | null;
  materieel: number | null;
  stelpost: number | null;
  onderaanneming: number | null;
  bedrag: number | null;
  subtotaal: number | null;
  totaal: number | null;
  itemtype: number;
  /** WpCalc export only: the kind, place and base of the row (#219), see staartCode.ts. */
  code?: string;
}

/** Per-staart-row breakdown computed live by calculator.
 *  Replaces cached schedule.staartRows for reporting. */
export interface StaartItemBreakdown {
  loon: number;
  materiaal: number;
  materieel: number;
  stelpost: number;
  onderaanneming: number;
  bedrag: number;       // base amount the percentage is applied to (for staart_risico/winst/etc)
  subtotaal: number;    // this row's total contribution (percentage * base, or sum of resource cols)
  totaal: number;       // running cumulative grand total up to and including this row
}

export interface CompanyInfo {
  name: string;
  postalAddress: string;
  /** Postcode apart van de plaats; afwezig in bestanden van daarvoor (dan staat hij in postalCity). */
  postalCode?: string;
  postalCity: string;
  visitAddress: string;
  visitCity: string;
  phone: string;
  fax: string;
  email: string;
  logoLeft: string;   // base64 encoded PNG (leeg = standaard logo)
  logoRight: string;  // base64 encoded PNG (leeg = standaard logo)
}

export interface ResourceLibraryItem {
  catalogueId?: string;
  catalogueVersion?: string;
  currency?: string;
  source?: string;
  priceDate?: string | null;
  referenceUnitPrice?: number | null;
  originalUnit?: string;
  unitSupported?: boolean;
  id: string;
  code: string;
  description: string;
  unit: CostUnit;
  resourceType: ResourceType;
  defaultUnitPrice: number | null;
  category: string;
}

export interface PriceOrigin {
  itemId: string;
  catalogueId: string;
  catalogueVersion: string;
  source: string;
  priceDate: string | null;
  currency: string;
  unit: CostUnit;
  price: number;
  appliedAt: string;
  locked: boolean;
}

export interface GridColumn {
  key: string;
  label: string;
  abbr?: string;
  width: number;
  minWidth: number;
  editable: boolean;
  type: 'text' | 'number' | 'currency' | 'computed' | 'unit-select' | 'vn-select' | 'tarief-select' | 'resource-select';
  align: 'left' | 'right' | 'center';
  tooltip?: string;
}

export interface SpreadsheetsData {
  sheets: SubSheet[];
  activeSheetId: string | null;
}

export interface ProjectFile {
  version: string;
  schedule: CostSchedule;
  items: CostItem[];
  resourceLibrary?: ResourceLibraryItem[];
  companyInfo: CompanyInfo;
  /** @deprecated v2.0 — use `spreadsheets` (v2.1+). Kept for backward-compat reading. */
  subSheets?: SubSheet[];
  spreadsheets?: SpreadsheetsData;
  offerte?: OfferteDocument;
  snapshots?: ProjectSnapshot[];
  brandSlug?: string;            // Referentie naar huisstijl (bijv. 'bouw1', 'custom')
  createdAt: string;
  modifiedAt: string;
  /** Het IFCX-bestand waar dit project uit komt, zodat gegevens van andere software bewaard blijven (#235). */
  ifcxSource?: IfcxSource;
}

export interface IfcxSource {
  /** De tekst van het bestand zoals het geopend of het laatst opgeslagen is. */
  text: string;
  /** Wat Calc direct daarna zou schrijven; verschilt dat niet, dan is er niets gewijzigd. */
  base?: string;
  /** Kenmerk van het bestand dat wij schreven, als daar ook wijzigingen van een ander in staan (#250). */
  onDisk?: string;
}

// ── Versioning / Snapshots ──

export interface ProjectSnapshot {
  id: string;
  label: string;                     // "Versie 31-03-2026" of "Offerte v2 naar klant"
  timestamp: string;                 // ISO datetime
  type: 'verstuurd' | 'concept' | 'definitief' | 'gewijzigd';
  notitie: string;                   // Gebruikersnotitie bij deze versie
  schedule: CostSchedule;            // Snapshot van schedule op dat moment
  items: CostItem[];                 // Snapshot van alle items
  offerte?: OfferteDocument;         // Snapshot van offerte (indien aanwezig)
  totaalExclBtw: number;             // Berekende totaal op moment van snapshot
}

export interface SnapshotDiff {
  type: 'added' | 'removed' | 'changed';
  itemId: string;
  field?: string;
  oldValue?: string | number | null;
  newValue?: string | number | null;
  description: string;
}

export interface DocumentTab {
  id: string;
  filePath: string | null;
  fileName: string;
  isModified: boolean;
  /** @internal Host identity is managed by the adapter, not by MCP arguments. */
  hostFile?: { id: string; version: string | number; readOnly: boolean };
  /** @internal Original file metadata retained for lossless host saves. */
  hostProject?: ProjectFile;
  /** @internal Per-tab UI/history context; use the individual store actions. */
  context?: Omit<DocumentData, 'items' | 'schedule'>;
  /** @internal The IFCX file this document came from; saving keeps everything in it that Calc does not know (#235). */
  ifcxSource?: IfcxSource;
  /** @internal Opened from IFCX without a path to save to (browser): the download is `.ifcx` again. */
  openedAsIfcx?: boolean;
  /** @internal `createdAt` of the opened project file, written back on save (knownbug 110). */
  createdAt?: string;
  /** @internal The bundled sample, never edited or saved; `updateDocument` drops this with the first change. */
  untouchedSample?: boolean;
  items: CostItem[];
  schedule: CostSchedule;
}

/** Snapshot of all per-document state, stored when switching tabs */
export interface DocumentData {
  items: CostItem[];
  schedule: CostSchedule;
  companyInfo: CompanyInfo;
  subSheets: SubSheet[];
  activeSubSheetId: string | null;
  offerte: OfferteDocument;
  projectInfo: ProjectInfo;
  snapshots: ProjectSnapshot[];
  undoStack: { items: CostItem[]; description: string }[];
  redoStack: { items: CostItem[]; description: string }[];
  /** Undo/redo of the sub-spreadsheets, kept per tab (knownbugs 121). */
  spreadsheetUndo?: SpreadsheetStep[];
  spreadsheetRedo?: SpreadsheetStep[];
  activeRow: number;
  activeCol: number;
  selectionStart: number | null;
  selectionEnd: number | null;
  scrollTop: number;
}

// ── Sub-sheets (deelberekeningen) ──

/** One undo or redo step of a spreadsheet. */
export interface SpreadsheetStep {
  sheetId: string;
  /** The sheet as it was; null: the sheet was not there (redo of a removal). */
  snapshot: SubSheet | null;
  /** The place of the sheet among the tabs, for a sheet that comes back. */
  index: number;
  /** The last undo step of the estimate at that moment (the entry itself), to see whether the estimate changed since. */
  estimateStep?: unknown;
}

export interface SubSheet {
  id: string;
  name: string;
  columns: number;  // default 10
  rows: number;     // default 50
  cells: Record<string, SubSheetCell>;  // keyed by "A1", "B2", etc.
  rowColors?: Record<number, string>;      // row index → hex color
  columnWidths?: Record<string, number>;   // col letter → px
  zoomLevel?: number;                      // 0.5..2.0, default 1.0
}

export type CellAlign = 'left' | 'center' | 'right';
export type CellFormat = 'auto' | 'number' | 'currency' | 'percentage' | 'text';

export interface CellBorder {
  style: 'none' | 'solid' | 'dashed';
  width: 1 | 2 | 3;
  color: string; // hex
}

export interface CellBorders {
  top?: CellBorder;
  right?: CellBorder;
  bottom?: CellBorder;
  left?: CellBorder;
}

export interface SubSheetCell {
  value: string;          // raw input (can be formula starting with =)
  computed?: number;      // evaluated numeric result (if formula)
  format?: CellFormat;
  bold?: boolean;
  italic?: boolean;
  align?: CellAlign;
  decimals?: number;      // number of decimal places (default 2)
  fontSize?: number;      // font size in px (default 11)
  borders?: CellBorders;
}

// ── Offerte module ──

export type OfferteType = 'particulier' | 'raw' | 'eenvoudig';
export type OfferteSectionType = 'technisch' | 'opties' | 'opdrachtgever' | 'betalingstermijnen' | 'garanties' | 'vrij' | 'meerwerk';

export interface OfferteDocument {
  id: string;
  type: OfferteType;
  offerteNummer: string;
  offerteDatum: string;
  geldigheid: number;
  geadresseerde: OfferteGeadresseerde;
  begeleidendSchrijven: string;
  secties: OfferteSection[];
  betalingstermijnen: BetalingsTermijn[];
  garanties: Garantie[];
  voorwaarden: string;
  ondertekening: Ondertekenaar[];
}

export interface OfferteGeadresseerde {
  naam: string;
  adres: string;
  postcode: string;
  plaats: string;
}

export interface OfferteSection {
  id: string;
  titel: string;
  type: OfferteSectionType;
  linkedChapterId: string | null;
  begeleidendeTekst: string;
  items: OfferteSectionItem[];
}

export interface OfferteSectionItem {
  id: string;
  onderdeel: string;
  omschrijving: string;
  afbeeldingPath: string | null;  // deprecated — use afbeeldingen[]
  linkedCostItemId: string | null;
  properties: OfferteProperty[];
  layers: OfferteMaterialLayer[];
  priceOverride: number | null;
  pricePerUnit: number | null;
  priceUnit: string | null;
  isSelected: boolean;
  // v2 fields
  afbeeldingen: OfferteImage[];
  subItems: string[];
}

export interface BetalingsTermijn {
  id: string;
  beschrijving: string;
  percentage: number;
  toelichting: string;
}

export interface Garantie {
  id: string;
  onderdeel: string;
  termijn: string;
  toelichting: string;
  linkedCostItemIds: string[];
}

export interface Ondertekenaar {
  naam: string;
  functie: string;
  email: string;
  telefoon: string;
}

export type LayerFunction = 'constructie' | 'isolatie' | 'beplating' | 'afwerking' | 'folie' | 'overig';

export interface OfferteProperty {
  id: string;
  name: string;
  value: string;
  unit?: string;
}

export interface OfferteMaterialLayer {
  id: string;
  material: string;
  thickness: number | null;
  function: LayerFunction;
  rcValue: number | null;
}

export interface ProjectProperty {
  id: string;
  name: string;
  value: number | null;
  unit: string;
  isDefault?: boolean;  // true for Bruto inhoud and BVO — cannot be deleted
}

// ── Offerte v2: afbeeldingen & projectinfo ──

export interface OfferteImage {
  id: string;
  path: string;
  thumbnail: string;  // base64 encoded
  caption?: string;
  widthMm?: number;
}

/**
 * Contract data for settlement during construction (issue #46): the basis for
 * later payment certificates (retention, advance recovery) and variations.
 * Amounts are excluding VAT, in the project currency.
 */
export interface ContractInfo {
  /** Contractor carrying out the work. */
  contractor: string;
  /** Contract or tender reference. */
  contractNumber: string;
  /** Date of the contract award, ISO YYYY-MM-DD. */
  contractDate?: string;
  /** Agreed contract sum excl. VAT; null = follow the estimate total. */
  contractSum: number | null;
  /** Retention withheld from each payment certificate, in percent (0–100). */
  retentionPercent: number;
  /** Advance payment excl. VAT, recovered over the payment certificates; 0 = none. */
  advancePayment: number;
}

export interface ProjectInfo {
  projectType: string;  // 'waterwoning' | 'woning' | 'renovatie' | 'utiliteit' | custom
  architect: string;
  locatie: string;
  bouwmethode: string;
  tekeningSoort: string;
  renderImages: OfferteImage[];
  projectFotos: OfferteImage[];
  aanhefType: string;  // 'dhr' | 'mevr' | 'fam' | etc.
  aanhefNaam: string;
}

export interface OfferteTemplate {
  id: string;
  name: string;
  projectType: string;
  sections: OfferteTemplateSection[];
  defaultBetalingstermijnen: BetalingsTermijn[];
  defaultGaranties: Garantie[];
  defaultVoorwaarden: string;
}

export interface OfferteTemplateSection {
  titel: string;
  type: OfferteSectionType;
  linkedChapterCodes: string[];
}

export function createDefaultProjectInfo(): ProjectInfo {
  return {
    projectType: '',
    architect: '',
    locatie: '',
    bouwmethode: '',
    tekeningSoort: '',
    renderImages: [],
    projectFotos: [],
    aanhefType: 'dhr',
    aanhefNaam: '',
  };
}

export function createDefaultProjectProperties(): ProjectProperty[] {
  return [
    { id: crypto.randomUUID(), name: 'Bruto inhoud', value: null, unit: 'm\u00B3', isDefault: true },
    { id: crypto.randomUUID(), name: 'BVO', value: null, unit: 'm\u00B2', isDefault: true },
  ];
}

/** Helper: check if a row type is a "staart" (surcharge) type */
export function isStagartRowType(rowType: RowType): boolean {
  return rowType.startsWith('staart_');
}

/** Helper: check if a row type can have children */
export function isContainerRowType(rowType: RowType): boolean {
  return rowType === 'chapter' || rowType === 'begrotingspost' || rowType === 'bewakingspost';
}
