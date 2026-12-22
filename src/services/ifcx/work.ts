import type { ProjectFile, SharedWork } from '@/types/costModel';
import { sharedEstimates } from '@/services/ifc/sharedEstimate';
import type { ComposedIfcxNode } from '@/services/ifc/ifcxCompose';

/**
 * Gedeelde werkzaamheden (`openaec::work`, #232): waar een begrotingspost en een taak uit de
 * planning allebei naar verwijzen, in plaats van naar elkaar.
 *
 * - Een werk uit een gelezen bestand bewaart Calc zoals het is, met zijn pad en de verwijzingen
 *   ernaar (`CostItem.workReferences`).
 * - Een post die aan objecten uit een model hangt en nog nergens naar verwijst, krijgt bij het
 *   schrijven een eigen werk. Dat staat niet in het project: bij het lezen gaat het eruit en bij
 *   het schrijven ontstaat het opnieuw, zodat het altijd bij de koppeling past.
 */
export const WORK_KEY = 'openaec::work';

/** Een pad zonder `/`: die leest IFC5 als verwijzing in een andere knoop (#136). */
export const cleanPath = (preferred: string): string => preferred.replace(/[^A-Za-z0-9_\-.:$]+/g, '-').replace(/^-+|-+$/g, '') || 'node';

/** Het pad van het werk dat Calc zelf bij een post schrijft; vast, zodat een planning ernaar kan blijven verwijzen. */
export const ownWorkPath = (itemId: string): string => cleanPath(`${itemId}-work`);

/** Alle werkzaamheden in een samengesteld bestand, waar ze ook in de boom hangen. */
export function readWorks(roots: ComposedIfcxNode[]): SharedWork[] {
  const works = new Map<string, SharedWork>();
  const visit = (node: ComposedIfcxNode) => {
    const attributes = node.attributes ?? {};
    if (node.path && WORK_KEY in attributes) {
      // Is de knoop ook een post, dan schrijft Calc die zelf al; twee keer zou dubbel tellen.
      const ours = Object.keys(attributes).some((key) => /^openaec::(calc|cost)::/.test(key));
      works.set(node.path, { path: node.path, attributes: ours ? { [WORK_KEY]: attributes[WORK_KEY] } : attributes });
    }
    Object.values(node.children ?? {}).forEach(visit);
  };
  roots.forEach(visit);
  return [...works.values()];
}

/** Haal de werken eruit die Calc zelf bij een post schreef en die niemand heeft aangepast of overgenomen. */
export function withoutOwnWorks(project: ProjectFile, works: SharedWork[]): SharedWork[] {
  if (works.length === 0) return works;
  const estimates = new Map(sharedEstimates(project.schedule, project.items).map((estimate) => [estimate.item.id, estimate]));
  const byPath = new Map(works.map((work) => [work.path, work]));
  const uses = new Map<string, number>();
  for (const { work } of [project, ...(project.snapshots ?? [])].flatMap((p) => p.items.flatMap((item) => item.workReferences ?? []))) {
    uses.set(work, (uses.get(work) ?? 0) + 1);
  }
  for (const item of project.items) {
    const path = ownWorkPath(item.id);
    const own = estimates.get(item.id)?.work;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (!own || uses.get(path) !== 1 || !same(item.workReferences, [{ work: path }]) || !same(byPath.get(path)?.attributes, { [WORK_KEY]: own })) continue;
    delete item.workReferences;
    byPath.delete(path);
  }
  return [...byPath.values()];
}
