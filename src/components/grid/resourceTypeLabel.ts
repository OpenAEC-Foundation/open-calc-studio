import type { TFunction } from 'i18next';
import { RESOURCE_TYPE_OPTIONS } from './gridConstants';

export { RESOURCE_TYPE_OPTIONS };

/**
 * Naam van een soort in de kolom Soort. "Overig" heet daar Stelpost: dat is
 * de kolom waar zijn geld in UI-2 terechtkomt. Leeg = geen soort.
 */
export function resourceTypeLabel(value: string | null | undefined, t: TFunction | ((key: string, fallback?: string) => string)): string {
  const tr = t as (key: string, fallback?: string) => string;
  switch (value) {
    case 'arbeid': return tr('dialogs:resourceTypes.arbeid', 'Labour');
    case 'materiaal': return tr('dialogs:resourceTypes.materiaal', 'Material');
    case 'materieel': return tr('dialogs:resourceTypes.materieel', 'Equipment');
    case 'onderaannemer': return tr('dialogs:resourceTypes.onderaannemer', 'Subcontractor');
    case 'overig': return tr('grid:columns.provisionalSum', 'Provisional sum');
    default: return tr('grid:columns.resourceTypeNone', '(none)');
  }
}
