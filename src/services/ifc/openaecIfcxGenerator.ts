import type { CostItem, CostSchedule } from '@/types/costModel';
import { ifcxEnvelope } from '@/services/ifcx/writeProject';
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
 */
export function generateOpenaecIfcx(schedule: CostSchedule, allItems: CostItem[]): string {
  const usedPaths = new Set<string>();
  const unique = (base: string) => { let path = base, n = 2; while (usedPaths.has(path)) path = `${base}-${n++}`; usedPaths.add(path); return path; };
  const segment = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'item';

  // Hoeveelheidsknopen eerst, zodat de posten in volgorde blijven bij lezen.
  const quantities: Record<string, unknown>[] = [];
  const estimates: Record<string, unknown>[] = [];
  for (const { item, label, quantity, estimate, quantityPath, targets } of sharedEstimates(schedule, allItems)) {
    const path = unique(item.id.startsWith('/') ? item.id : `/estimates/${segment(item.id)}`);
    const source = quantityPath ? unique(quantityPath) : path;
    if (quantityPath) quantities.push({ path: source, attributes: { 'openaec::quantity': quantity } });
    estimates.push({
      path,
      attributes: {
        'openaec::label': label || path,
        ...(quantityPath ? {} : { 'openaec::quantity': quantity }),
        'openaec::cost::estimateItem': { quantity: source, ...estimate },
        ...(targets.length ? { 'openaec::links': targets.map((target) => ({ relation: 'costs', target })) } : {}),
      },
    });
  }

  const envelope = ifcxEnvelope(`urn:openaec:open-calc-studio:${schedule.id}:costs`,
    `OpenAEC shared cost export (openaec::cost::estimateItem, direct costs only): ${schedule.name}`, new Date().toISOString());
  return JSON.stringify({
    ...envelope,
    // `version` blijft voor oudere lezers.
    header: { ...envelope.header, version: 'ifcx_alpha' },
    data: [...quantities, ...estimates],
  }, null, 2);
}
