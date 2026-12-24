import i18next from 'i18next';
import { runCommand } from '@/commands/buttons';
import { useAppStore } from '@/state/appStore';
import { confirmThen } from '@/utils/confirmDialog';

/** So many rows are named in the question; of the others only the number. */
const NAMED = 5;

/**
 * Delete a spreadsheet for a button or menu. An empty one goes at once: Ctrl+Z brings it back. With something in it, or
 * with rows that take their quantity from it, the question comes first and says which rows those are. Formulas cannot
 * read another spreadsheet, so nothing else depends on it.
 */
export function askDeleteSheet(id: string): void {
  const { subSheets, items } = useAppStore.getState();
  const sheet = subSheets.find((ss) => ss.id === id);
  if (!sheet) return;
  const linked = items
    .filter(({ quantityLink, measurementLines }) => [quantityLink, ...(measurementLines ?? []).map((line) => line.link)]
      .some((link) => link?.source === 'spreadsheet' && link.sheetId === id))
    .map((item) => [item.nr || item.code, item.description.split('\n')[0].slice(0, 60)].filter(Boolean).join(' '));
  const filled = Object.values(sheet.cells).some((cell) => String(cell.value ?? '') !== '');
  const more = linked.length > NAMED ? [`… (+${linked.length - NAMED})`] : [];
  const question = i18next.t('grid:subsheet.deleteConfirm')
    + (linked.length ? `\n\n${i18next.t('grid:subsheet.deleteLinked')}\n${[...linked.slice(0, NAMED), ...more].join('\n')}` : '');
  confirmThen((filled || linked.length > 0) && question, () => { void runCommand('sheet.remove', { id }); });
}
