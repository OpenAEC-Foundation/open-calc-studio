import type { CostItem, CostSchedule, SharedWork } from '@/types/costModel';
import { composeIfcx, type ComposedIfcxNode } from '@/services/ifc/ifcxCompose';
import { modelObjectPath, sharedEstimates } from '@/services/ifc/sharedEstimate';
import { ITEM_WORK, NAME_KEY } from './calcSchema';
import { WORK_KEY, ownWorkPath, readWorks } from './work';

/**
 * De werkzaamheden waar een post naar kan verwijzen (#249): wat er in het project staat, met de
 * namen van de bouwdelen en de taken uit het geopende bestand. `work.ts` leest en schrijft ze.
 */
export interface ProjectWork {
  id: string;
  name: string;
  elements: { id: string; name: string }[];
  /**
   * `file`: stond in het bestand toen het geopend of het laatst opgeslagen werd. `new`: daarna in
   * Calc gemaakt. `model`: maakt Calc bij het opslaan voor een post die aan een model hangt.
   */
  source: 'file' | 'new' | 'model';
  /** Namen van de taken in de planning die ernaar verwijzen. */
  tasks: string[];
  /** De regels in de begroting die ernaar verwijzen. */
  rowIds: string[];
}

type Content = { name?: unknown; elements?: unknown };
const contentOf = (work: SharedWork): Content => (work.attributes[WORK_KEY] ?? {}) as Content;
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export const workName = (work: SharedWork): string => text(contentOf(work).name) || work.path;

/** Het werk dat bij de modelkoppeling van een post hoort, of die post er nu naar verwijst of niet. */
export function modelWorks(schedule: CostSchedule, items: CostItem[]): Map<string, SharedWork> {
  return new Map(sharedEstimates(schedule, items).flatMap(({ item, work }): [string, SharedWork][] =>
    (work ? [[item.id, { path: ownWorkPath(item.id), attributes: { [WORK_KEY]: work } }]] : [])));
}

/** Staat er iets met dit pad in het bestand? Dan kan een planning ernaar verwijzen en blijft het staan. */
export const isInFile = (file: string | undefined, path: string): boolean => !!file?.includes(JSON.stringify(path));

export const worksInFile = (file: string): SharedWork[] => readWorks(rootsOf(file));

function rootsOf(file: string | undefined): ComposedIfcxNode[] {
  if (!file) return [];
  try { return composeIfcx((JSON.parse(file.startsWith('\uFEFF') ? file.slice(1) : file) as { data?: unknown } | null)?.data); } catch { return []; }
}

/** Namen van knopen, en per werk de taken: knopen uit de planning die ernaar verwijzen. */
function namesIn(file: string | undefined) {
  const names = new Map<string, string>(), tasks = new Map<string, string[]>();
  const seen = new Set<string>();
  const visit = (node: ComposedIfcxNode) => {
    if (node.path && seen.has(node.path)) return;
    if (node.path) seen.add(node.path);
    Object.values(node.children ?? {}).forEach(visit);
    if (!node.path) return;
    const attributes = node.attributes ?? {};
    const name = text(attributes['openaec::label']) || text(attributes[NAME_KEY]);
    if (name) names.set(node.path, name);
    if (!Object.keys(attributes).some((key) => key.startsWith('openaec::planning::'))) return;
    const task = text((attributes['openaec::planning::activity'] as { name?: unknown } | undefined)?.name) || name || node.path;
    const references = attributes[ITEM_WORK.key];
    const works = Array.isArray(references) ? references.map((reference) => text((reference as { work?: unknown } | null)?.work)) : [];
    for (const work of new Set(works)) tasks.set(work, [...(tasks.get(work) ?? []), task]);
  };
  rootsOf(file).forEach(visit);
  return { names, tasks };
}

/** Eén keuze per werk, ook als meer taken ernaar verwijzen. `file` is de tekst van het geopende IFCX-bestand. */
export function projectWorks(schedule: CostSchedule, items: CostItem[], file?: string): ProjectWork[] {
  const works = new Map((schedule.ifcx?.works ?? []).map((work) => [work.path, work]));
  const rows = new Map<string, string[]>();
  const use = (work: string, rowId: string) => rows.set(work, [...(rows.get(work) ?? []), rowId]);
  for (const item of items) for (const work of new Set((item.workReferences ?? []).map((reference) => reference.work))) use(work, item.id);

  const fromModel = new Set<string>();
  const linked = new Set(items.filter((item) => item.workReferences?.length).map((item) => item.id));
  for (const [rowId, work] of modelWorks(schedule, items)) {
    if (linked.has(rowId) || works.has(work.path)) continue;
    works.set(work.path, work);
    fromModel.add(work.path);
    use(work.path, rowId);
  }
  if (works.size === 0) return [];

  const { names, tasks } = namesIn(file);
  const wanted = new Set([...works.values()].flatMap((work) => strings(contentOf(work).elements)).filter((id) => !names.has(id)));
  if (wanted.size > 0) {
    for (const model of schedule.ifcTakeoff?.models ?? []) for (const element of model.elements) {
      const path = modelObjectPath(model, element);
      if (wanted.has(path) && element.name) names.set(path, element.name);
    }
  }
  return [...works.values()].map((work) => ({
    id: work.path,
    name: workName(work),
    elements: [...new Set(strings(contentOf(work).elements))].map((id) => ({ id, name: names.get(id) ?? id })),
    source: fromModel.has(work.path) ? 'model' : isInFile(file, work.path) ? 'file' : 'new',
    tasks: tasks.get(work.path) ?? [],
    rowIds: rows.get(work.path) ?? [],
  }));
}

/** Woorden in de naam, de bron, de taken of de bouwdelen; en alleen werken met een van deze bouwdelen. */
export function filterWorks(works: ProjectWork[], search: string, sourceOf: (work: ProjectWork) => string = () => '', elements?: ReadonlySet<string>): ProjectWork[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return works.filter((work) => {
    if (elements && !work.elements.some((element) => elements.has(element.id))) return false;
    const all = [work.name, sourceOf(work), ...work.tasks, ...work.elements.map((element) => element.name)].join(' ').toLowerCase();
    return words.every((word) => all.includes(word));
  });
}
