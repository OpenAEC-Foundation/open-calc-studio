import type { CostUnit } from '../../types/costModel';

/** De eenheden van de begroting, voor controle van een recept van buiten. */
const UNITS: readonly CostUnit[] = ['st', 'm', 'm²', 'm³', 'kg', 'ton', 'uur', 'dgn', 'km', 'keer', 'ls', 'week', 'mnd', 'post', '%', 'pm'];
export const COST_UNITS: ReadonlySet<string> = new Set(UNITS);
