import type { CostItem, CostSchedule } from '@/types/costModel';
import { ITEM_WORK } from '@/services/ifcx/calcSchema';
import { WORK_KEY, cleanPath, ownWorkPath } from '@/services/ifcx/work';
import { ifcClass, ifcxEnvelope, modelObjectNodes, projectMetadata, type IfcxNode } from '@/services/ifcx/writeProject';
import { sharedEstimates } from './sharedEstimate';

/**
 * Export in het gedeelde OpenAEC-kostenprofiel (`openaec::cost::estimateItem`, issue #69).
 *
 * Alleen de geprijsde posten, zonder hoofdstukken, onderliggende regels, staartkosten of btw;
 * zie `sharedEstimate.ts`. De volledige begroting staat in de gewone IFCX (`writeProject.ts`),
 * waarin dezelfde posten ook dit profiel dragen.
 *
 * `quantity` is in het gedeelde schema een verwijzing: naar de `/quantities/…`-knoop als de
 * hoeveelheid uit een IFCX-model komt, en anders naar de post zelf, die dan
 * `openaec::quantity` draagt.
 *
 * Een post verwijst met `openaec::work::reference` naar zijn werk, zoals in de gewone IFCX.
 */
export function generateOpenaecIfcx(schedule: CostSchedule, allItems: CostItem[]): string {
  const works: IfcxNode[] = [...(schedule.ifcx?.works ?? [])];
  const usedPaths = new Set(works.map((work) => work.path));
  const unique = (base: string) => { let path = base, n = 2; while (usedPaths.has(path)) path = `${base}-${n++}`; usedPaths.add(path); return path; };
  const segment = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'item';

  // Hoeveelheidsknopen eerst, zodat de posten in volgorde blijven bij lezen.
  const quantities: IfcxNode[] = [];
  const estimates: IfcxNode[] = [];
  const project: IfcxNode = {
    path: unique(cleanPath(`${schedule.id || 'schedule'}-project`)),
    attributes: { 'bsi::ifc::class': ifcClass('IfcProject'), ...projectMetadata(schedule) },
  };
  for (const { item, label, quantity, estimate, quantityPath, targets, work } of sharedEstimates(schedule, allItems)) {
    const path = unique(item.id.startsWith('/') ? item.id : `/estimates/${segment(item.id)}`);
    const source = quantityPath ? unique(quantityPath) : path;
    if (quantityPath) quantities.push({ path: source, attributes: { 'openaec::quantity': quantity } });
    let references = item.workReferences ?? [];
    if (work && references.length === 0) {
      const workPath = unique(ownWorkPath(item.id));
      references = [{ work: workPath }];
      works.push({ path: workPath, attributes: { [WORK_KEY]: work } });
    }
    estimates.push({
      path,
      attributes: {
        'openaec::label': label || path,
        ...(quantityPath ? {} : { 'openaec::quantity': quantity }),
        'openaec::cost::estimateItem': { quantity: source, ...estimate },
        ...(targets.length ? { 'openaec::links': targets.map((target) => ({ relation: 'costs', target })) } : {}),
        ...(references.length ? { [ITEM_WORK.key]: references } : {}),
      },
    });
  }

  const objects = (schedule.ifcTakeoff?.models ?? []).flatMap((model) => modelObjectNodes(model, works, (path) => !usedPaths.has(path) && !!usedPaths.add(path)));

  const envelope = ifcxEnvelope(`urn:openaec:open-calc-studio:${schedule.id}:costs`,
    `OpenAEC shared cost export (openaec::cost::estimateItem, direct costs only): ${schedule.name}`, new Date().toISOString());
  return JSON.stringify({
    ...envelope,
    // `version` blijft voor oudere lezers.
    header: { ...envelope.header, version: 'ifcx_alpha' },
    data: [project, ...quantities, ...estimates, ...works, ...objects],
  }, null, 2);
}
