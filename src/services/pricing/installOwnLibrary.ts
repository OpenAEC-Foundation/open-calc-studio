// Keep a prepared own price library on this computer and switch it on for the
// open estimate (#104). One path for the library dialog, Backstage BMEcat/ZSX
// and the estimate import's "Import as price library instead".
import { uiText } from '@/i18n/uiText';
import { confirmDialog } from '@/utils/confirmDialog';
import { knownUnit } from '@/services/importers/core';
import { activateOwnLibrary } from './choosePriceCountry';
import { saveOwnLibrary } from './ownLibraries';
import type { PreparedOwnLibrary } from './ownLibraryImport';

const listCodes = (codes: string[]) => codes.slice(0, 10).join(', ') + (codes.length > 10 ? ', …' : '');

const droppedText = (prepared: PreparedOwnLibrary) =>
  uiText('pricing.ownDropped', 'No longer in the new version ({{count}}): {{codes}}. Rows that use them keep their price.', { count: prepared.dropped.length, codes: listCodes(prepared.dropped) });

/** What replacing a library with a file of changes only would lose; '' when nothing. */
export const partialLoss = (prepared: PreparedOwnLibrary): string => prepared.partial && prepared.dropped.length > 0
  ? `${uiText('diagnostics.ketenstandaardPartial', 'The supplier marked this file as changed articles only. Articles that are not in it are not in this library.')} ${droppedText(prepared)}`
  : '';

/**
 * Save and activate. Asks before replacing an own library with the same ID,
 * unless the user chose "New version…" (`askReplace: false`). Returns false
 * when the user kept the old one. A file with changes only that would drop
 * articles is always asked about, with the articles that go.
 */
export async function installOwnLibrary(prepared: PreparedOwnLibrary, { askReplace = true }: { askReplace?: boolean } = {}): Promise<boolean> {
  const loses = partialLoss(prepared);
  if ((askReplace || loses) && prepared.replaces
    && !await confirmDialog([uiText('pricing.ownReplace', 'There is already an own library “{{name}}” on this computer. Replace it with this file? Price links in estimates stay valid.', { name: prepared.replaces.name }), loses].filter(Boolean).join('\n\n'))) return false;
  await saveOwnLibrary(prepared.library);
  activateOwnLibrary(prepared.library.id);
  return true;
}

/**
 * What to tell the user after an import: count, repeated codes, codes no
 * longer in a new version, and what the file reader warned about (for
 * example a BC3 file without currency, #127).
 */
export function ownLibraryImportedMessage(prepared: PreparedOwnLibrary): string {
  const parts = [uiText('pricing.ownImported', '“{{name}}” imported: {{count}} resources. It is kept on this computer.', { name: prepared.library.name, count: prepared.library.count })];
  if (prepared.duplicates.length > 0) {
    parts.push(uiText('pricing.ownDuplicates', 'Codes that appear more than once got a suffix (~2, ~3) ({{count}}): {{codes}}.', { count: prepared.duplicates.length, codes: listCodes(prepared.duplicates) }));
  }
  if (prepared.dropped.length > 0) {
    parts.push(droppedText(prepared));
  }
  const unpriced = prepared.items.filter(item => item.defaultUnitPrice === null).length;
  if (unpriced > 0) parts.push(uiText('pricing.ownWithoutPrice', 'Without a price: {{count}}.', { count: unpriced }));
  // BMEcat names its unknown units itself.
  const units = prepared.library.origin === 'bmecat' ? [] : [...new Set(prepared.items.map(item => item.unit as string).filter(unit => knownUnit(unit) === undefined))];
  if (units.length > 0) parts.push(uiText('pricing.ownUnitsKept', 'Units kept as written in the file; the price is per that unit: {{units}}.', { units: listCodes(units) }));
  if (prepared.library.currency && prepared.library.origin !== 'json' && prepared.library.origin !== 'bc3') {
    parts.push(uiText('pricing.ownPricesIn', 'Prices in {{currency}}.', { currency: prepared.library.currency }));
  }
  // Each warning as its own sentence, also when the text has no full stop.
  parts.push(...prepared.warnings.map(w => /[.!?。！？]$/.test(w.trim()) ? w : `${w}.`));
  return parts.join(' ');
}
