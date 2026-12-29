import { regelParts } from '@/services/calculation/regelParts';
import type { CostItem } from '@/types/costModel';

/**
 * Regels zonder post erboven (direct onder een hoofdstuk of op het hoogste
 * niveau; een .calc-import maakt ze) als post, met aantal × prijs per eenheid.
 * De uitwisselformaten kennen een regel alleen binnen een post: de ene
 * exporter liet hem weg, de andere schreef zijn bedrag als eenheidsprijs.
 * Zonder aantal is er geen bedrag om te delen en telt de prijs van de regel.
 */
export function looseLinesAsItems(items: CostItem[]): CostItem[] {
  const posts = new Set(items.filter((it) => it.rowType === 'begrotingspost' || it.rowType === 'bewakingspost').map((it) => it.id));
  const isLoose = (it: CostItem) => it.rowType === 'regel' && !posts.has(it.parentId ?? '');
  if (!items.some(isLoose)) return items;
  return items.map((it): CostItem => {
    if (!isLoose(it)) return it;
    const { costPerUnit, labourAmount } = regelParts({ ...it, quantity: 1 });
    const unitPrice = it.quantity ? it.total / it.quantity : costPerUnit;
    return {
      ...it, rowType: 'begrotingspost', unitPrice, normUnitPrice: unitPrice - labourAmount, laborPrice: labourAmount || null,
      materialPrice: null, normQuantity: null, normFactor: null, percentageBase: undefined,
    };
  });
}
