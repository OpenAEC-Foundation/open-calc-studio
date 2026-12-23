/**
 * The works (jobs) that items and the tasks of a planning both refer to (#249). What a work is and how it is saved is in
 * src/services/ifcx/work.ts. A work only ever comes in here: cutting a link leaves it, because a planning may use it.
 */
import { useAppStore } from '@/state/appStore';
import type { CostItem, SharedWork, WorkReference } from '@/types/costModel';
import { filterWorks, isInFile, modelWorks, projectWorks, type ProjectWork } from '@/services/ifcx/projectWorks';
import { WORK_KEY, ownWorkPath } from '@/services/ifcx/work';
import { sameValue } from '../sameValue';
import { byId, fail, pageOf, row, store, type Handlers } from './common';

/** The IFCX file that the estimate was opened from or saved in last. */
const file = () => { const { documents, activeDocumentId } = store(); return documents.find(({ id }) => id === activeDocumentId)?.ifcxSource?.text; };
const works = () => { const { schedule, items } = store(); return projectWorks(schedule, items, file()); };
const work = (id: string) => byId(works(), id, 'work', 'work.list');

const output = ({ id, name, source, elements, tasks, rowIds }: ProjectWork) => ({
  id, name, source, elements, ...(tasks.length ? { tasks } : {}), ...(rowIds.length ? { rowIds } : {}),
});

function itemRow(id: string): CostItem {
  const item = row(id);
  return item.rowType === 'begrotingspost' ? item : fail(`row ${id} is not an item; only an item is linked to a work.`);
}

/** The new references of rows, and works that the estimate did not hold yet. */
function save(references: Map<string, WorkReference[]>, added: (SharedWork | undefined)[]): void {
  useAppStore.setState(({ items, schedule }) => {
    const kept = [...(schedule.ifcx?.works ?? [])];
    for (const one of added) if (one && !kept.some(({ path }) => path === one.path)) kept.push(one);
    return {
      items: items.map(item => {
        const now = references.get(item.id);
        if (!now) return item;
        const { workReferences: _before, ...rest } = item;
        return now.length ? { ...rest, workReferences: now } : rest;
      }),
      ...(kept.length === (schedule.ifcx?.works ?? []).length ? {} : { schedule: { ...schedule, ifcx: { ...schedule.ifcx, works: kept } } }),
    };
  });
}

/** The work that Calc wrote for this row stays when it is in the file already: a task may refer to it. */
function leftBehind(rowId: string): SharedWork | undefined {
  const { schedule, items } = store();
  if (row(rowId).workReferences?.length) return undefined;
  const own = modelWorks(schedule, items).get(rowId);
  return own && isInFile(file(), own.path) ? own : undefined;
}

export const workHandlers: Handlers = {
  'work.list': ({ search = '', ...page }: { search?: string; limit?: number; offset?: number }) => {
    const { entries, ...found } = pageOf(filterWorks(works(), search), page);
    return { ...found, works: entries.map(output) };
  },

  'work.add': ({ name, rowId }: { name: string; rowId?: string }) => {
    const id = crypto.randomUUID();
    const { schedule, items } = store();
    const own = rowId ? modelWorks(schedule, items).get(itemRow(rowId).id) : undefined;
    const elements = (own?.attributes[WORK_KEY] as { elements: string[] } | undefined)?.elements ?? [];
    save(new Map<string, WorkReference[]>(rowId ? [[rowId, [{ work: id }]]] : []), [rowId ? leftBehind(rowId) : undefined, { path: id, attributes: { [WORK_KEY]: { name: name.trim(), elements } } }]);
    return output(work(id));
  },

  'work.link': ({ rowId, workId, elements }: { rowId: string; workId: string; elements?: string[] }) => {
    itemRow(rowId);
    const chosen = work(workId);
    const other = elements?.find(id => !chosen.elements.some(element => element.id === id));
    if (other !== undefined) fail(`${other} is not an element of this work; work.list has them.`);
    // All of its elements is the whole work, also when an element comes to it later.
    const part = elements && chosen.elements.map(({ id }) => id).filter(id => elements.includes(id));
    const reference: WorkReference = { work: workId, ...(part && part.length < chosen.elements.length ? { elements: part } : {}) };
    // The work of its own model link: there is nothing to choose.
    if (chosen.source === 'model' && workId === ownWorkPath(rowId) && !reference.elements) return output(chosen);
    const references = new Map<string, WorkReference[]>([[rowId, [reference]]]);
    const added = [leftBehind(rowId)];
    if (chosen.source === 'model') {
      // Calc made this one for another row. Two rows share it now, so it no longer follows the model link of that row.
      const { schedule, items } = store();
      for (const [owner, own] of modelWorks(schedule, items)) if (own.path === workId) {
        added.push(own);
        if (owner !== rowId) references.set(owner, [{ work: workId }]);
      }
    }
    if (!sameValue(row(rowId).workReferences, references.get(rowId))) save(references, added);
    return output(work(workId));
  },

  'work.unlink': ({ rowId, workId }: { rowId: string; workId?: string }) => {
    const references = row(rowId).workReferences ?? [];
    const { schedule, items } = store();
    const byModel = () => fail(`row ${rowId} has the work that goes with its link to a model; that one comes back by itself.`);
    const own = modelWorks(schedule, items).get(rowId);
    if (!references.length) { if (own) byModel(); fail(`row ${rowId} has no link with a work.`); }
    if (workId && !references.some(reference => reference.work === workId)) fail(`row ${rowId} has no link with work ${workId}.`);
    let left = workId ? references.filter(reference => reference.work !== workId) : [];
    // Without a link the row gets the work of its model link again; that may be in the project already.
    if (!left.length && own && schedule.ifcx?.works?.some(({ path }) => path === own.path)) left = [{ work: ownWorkPath(rowId) }];
    if (sameValue(left, references)) byModel();
    save(new Map([[rowId, left]]), []);
    return { rowId, workIds: left.map(reference => reference.work) };
  },
};
