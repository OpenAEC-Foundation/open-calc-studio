import type { CostItem, CostSchedule, OfferteDocument, ProjectFile, ProjectSnapshot } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { FILE_FORMAT_VERSION, deserializeProject } from '@/services/file/fileService';
import { composeIfcx, ifcxClassOf, type ComposedIfcxNode } from '@/services/ifc/ifcxCompose';
import type { RefKind, Refs } from './codec';
import {
  COMPANY, DESCRIPTION_KEY, DOCUMENT_ATTRIBUTES, EXCHANGE_SOURCE, IFC_GUID_KEY, ITEM_ATTRIBUTES, ITEM_KEY, NAME_KEY, PRICE_KEY, priceFields,
  PDF_SOURCE, PROJECT_ATTRIBUTES, QUOTATION, SCHEDULE_ATTRIBUTES, SCHEDULE_KEY, SNAPSHOT, SPREADSHEET, TAKEOFF_MODEL,
} from './calcSchema';
import { IFCX_LAYOUT } from './schemaVersion';
import { readWorks, withoutOwnWorks } from './work';

/**
 * Lees een compleet Calc-project uit IFCX: de omgekeerde weg van `writeProject.ts`.
 *
 * Calc leest zijn eigen attributen (`openaec::calc::…`). De gedeelde (`openaec::quantity`,
 * `openaec::cost::estimateItem`, `openaec::label`) en de totalen zijn daarvan afgeleid en
 * worden hier niet teruggelezen. Gedeelde werkzaamheden wel, zie `work.ts`.
 */

type Node = ComposedIfcxNode;
type Attributes = Record<string, unknown>;

const attributesOf = (node: Node): Attributes => node.attributes ?? {};
const childrenOf = (node: Node): Node[] => Object.values(node.children ?? {});
const isItem = (node: Node) => ITEM_KEY in attributesOf(node) || ifcxClassOf(node) === 'IfcCostItem';
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const idIn = (value: unknown): string => (value && typeof value === 'object' ? str((value as { id?: unknown }).id) : '');

/** Vertaalt paden terug naar id's. Paden zijn uniek in het bestand, dus één lijst is genoeg. */
class Ids implements Refs {
  private ids = new Map<string, string>();
  constructor(roots: Node[]) {
    const own: [RefKind, string][] = [['item', ITEM_KEY], ['sheet', SPREADSHEET.key], ['pdf', PDF_SOURCE.key], ['model', TAKEOFF_MODEL.key]];
    const visit = (node: Node) => {
      const attributes = attributesOf(node);
      for (const [kind, key] of own) {
        const id = idIn(attributes[key]);
        if (id && node.path) this.ids.set(`${kind}:${node.path}`, id);
      }
      childrenOf(node).forEach(visit);
    };
    roots.forEach(visit);
  }
  toPath(_kind: RefKind, id: string): string { return id; }
  toId(kind: RefKind, path: string): string { return this.ids.get(`${kind}:${path}`) ?? path; }
}

function readItems(parent: Node, refs: Refs): CostItem[] {
  const out: CostItem[] = [];
  const visit = (nodes: Node[], parentId: string | null, depth: number) => {
    const items = nodes.filter(isItem).map((node) => {
      const attributes = attributesOf(node);
      const fields = Object.assign({}, ...ITEM_ATTRIBUTES.map((a) => a.read(attributes, refs))) as CostItem;
      const item: CostItem = {
        ...fields,
        id: fields.id || node.path || crypto.randomUUID(),
        parentId,
        depth,
        code: str(attributes[NAME_KEY]),
        description: str(attributes[DESCRIPTION_KEY]),
        ifcGuid: str(attributes[IFC_GUID_KEY]),
      };
      priceFields.afterRead(item, attributes[PRICE_KEY] as Parameters<typeof priceFields.afterRead>[1]);
      return { node, item };
    });
    // De volgorde van sleutels in JSON is geen afspraak, `sortOrder` wel (knownbug 99).
    items.sort((a, b) => a.item.sortOrder - b.item.sortOrder);
    for (const { node, item } of items) {
      out.push(item);
      visit(childrenOf(node), item.id, depth + 1);
    }
  };
  visit(childrenOf(parent), null, 0);
  return out;
}

/** De begroting onder een houder: het project zelf, of een momentopname. */
function readEstimate(holder: Node, refs: Refs): { schedule: CostSchedule; items: CostItem[]; offerte?: OfferteDocument } | null {
  const children = childrenOf(holder);
  const scheduleNode = children.find((child) => SCHEDULE_KEY in attributesOf(child));
  if (!scheduleNode) return null;
  const attributes = attributesOf(scheduleNode);
  const values = <T extends object>(attribute: { read(attributes: Attributes, refs: Refs): { value?: T } }): T[] =>
    children.map((child) => attribute.read(attributesOf(child), refs).value).filter((value): value is T => value !== undefined);

  const fields = Object.assign({},
    ...SCHEDULE_ATTRIBUTES.map((a) => a.read(attributes, refs)),
    ...PROJECT_ATTRIBUTES.map((a) => a.read(attributesOf(holder), refs))) as CostSchedule;
  const schedule: CostSchedule = {
    ...fields,
    id: fields.id || scheduleNode.path || crypto.randomUUID(),
    name: str(attributes[NAME_KEY]),
    description: str(attributes[DESCRIPTION_KEY]),
    ifcGuid: str(attributesOf(holder)[IFC_GUID_KEY]),
  };
  const pdfs = values(PDF_SOURCE);
  if (schedule.pdfWorkspace) schedule.pdfWorkspace = { ...schedule.pdfWorkspace, sources: pdfs };
  else if (pdfs.length > 0) schedule.pdfWorkspace = { version: 1, activeSourceId: pdfs[0].id, sources: pdfs };
  const models = values(TAKEOFF_MODEL);
  if (schedule.ifcTakeoff || models.length > 0) schedule.ifcTakeoff = { models, entries: schedule.ifcTakeoff?.entries ?? [] };
  const exchangeNode = children.find((child) => EXCHANGE_SOURCE.key in attributesOf(child));
  const exchange = exchangeNode && EXCHANGE_SOURCE.read(attributesOf(exchangeNode), refs).value;
  if (exchangeNode && exchange) schedule.budgetExchange = { ...exchange, snapshot: readItems(exchangeNode, refs) };

  const [offerte] = values(QUOTATION);
  return { schedule, items: readItems(scheduleNode, refs), ...(offerte ? { offerte } : {}) };
}

/** Staat er een Calc-project in deze IFCX-data (in de vorm van `writeProject.ts`)? */
export const isCalcIfcx = (data: unknown): boolean =>
  Array.isArray(data) && data.some((node) => !!node && typeof node === 'object' && SCHEDULE_KEY in ((node as Node).attributes ?? {}));

/** `null` als het geen Calc-project in IFCX is; dan is het een ander IFCX-profiel of een gewoon bestand. */
export const ifcxToProject = (json: string): ProjectFile | null => calcIfcxToProject(JSON.parse(json));

/** Idem, vanaf de al gelezen JSON. */
export function calcIfcxToProject(doc: { header?: unknown; data?: unknown } | null): ProjectFile | null {
  if (!isCalcIfcx(doc?.data)) return null;
  const roots = composeIfcx(doc!.data);
  const refs = new Ids(roots);

  // Het project is de knoop met de begroting eronder die zelf geen momentopname is.
  const find = (nodes: Node[]): Node | undefined => {
    for (const node of nodes) {
      if (SNAPSHOT.key in attributesOf(node)) continue;
      if (childrenOf(node).some((child) => SCHEDULE_KEY in attributesOf(child))) return node;
      const deeper = find(childrenOf(node));
      if (deeper) return deeper;
    }
    return undefined;
  };
  const schedules = { attributes: {}, children: Object.fromEntries(roots.map((root, i) => [String(i), root])) };
  const project = find([...roots, schedules]) ?? schedules;
  const estimate = readEstimate(project, refs);
  if (!estimate) return null;

  const file = Object.assign({}, ...DOCUMENT_ATTRIBUTES.map((a) => a.read(attributesOf(project), refs))) as
    Pick<ProjectFile, 'version' | 'createdAt' | 'modifiedAt' | 'brandSlug' | 'resourceLibrary'> & { activeSheetId: string | null; layout: number };
  if (file.layout > IFCX_LAYOUT) {
    throw new Error(uiText('diagnostics.fileService.thisFileUsesANewerIfcCalcFormat',
      'This file uses a newer .ifcCalc format ({{p0}}) than this app supports (up to {{p1}}). Update Open Calc Studio to open it.',
      { p0: `IFCX ${file.layout}`, p1: `IFCX ${IFCX_LAYOUT}` }));
  }

  const children = childrenOf(project);
  const now = new Date().toISOString();
  const snapshots = children.flatMap((child): ProjectSnapshot[] => {
    const header = SNAPSHOT.read(attributesOf(child), refs).value;
    const saved = header && readEstimate(child, refs);
    return saved ? [{ ...header, ...saved }] : [];
  });
  const company = children.map((child) => COMPANY.read(attributesOf(child), refs).value).find(Boolean);
  const { activeSheetId, layout: _layout, ...rest } = file;
  // Via de gewone lezer, zodat een ouder bestand dezelfde migraties krijgt als een .ifcCalc.
  const result = deserializeProject(JSON.stringify({
    ...rest,
    version: file.version || FILE_FORMAT_VERSION,
    createdAt: file.createdAt || now,
    modifiedAt: file.modifiedAt || now,
    ...estimate,
    ...(company ? { companyInfo: company } : {}),
    spreadsheets: { sheets: children.flatMap((child) => SPREADSHEET.read(attributesOf(child), refs).value ?? []), activeSheetId },
    ...(snapshots.length > 0 ? { snapshots } : {}),
  }));
  const works = withoutOwnWorks(result, readWorks(roots));
  const schemaInHeader = !!(doc!.header as { openaecSchema?: unknown } | undefined)?.openaecSchema;
  if (works.length > 0 || schemaInHeader) {
    const ifcx = { ...(works.length > 0 ? { works } : {}), ...(schemaInHeader ? { schemaInHeader } : {}) };
    // Ook bij een momentopname, zodat een verwijzing daarin haar werk houdt.
    for (const { schedule } of [result, ...(result.snapshots ?? [])]) schedule.ifcx = structuredClone(ifcx);
  }
  return result;
}
