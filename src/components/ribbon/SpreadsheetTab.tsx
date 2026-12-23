import { useTranslation } from "react-i18next";
import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import RibbonButtonStack from "./RibbonButtonStack";
import { selectHelpProps } from "./ribbonCommands";
import {
  sheetAddIcon,
  sheetDeleteIcon,
  textBoldIcon,
  textItalicIcon,
  textAlignLeftIcon,
  textAlignCenterIcon,
  textAlignRightIcon,
  decimalUpIcon,
  decimalDownIcon,
} from "./icons";
import { useAppStore, useAppStoreFields } from "../../state/appStore";
import { currencySymbol } from '@/utils/formatting';
import { confirmThen } from '@/utils/confirmDialog';
import { colIndexFromLabel, colLabelFromIndex } from '@/services/spreadsheet/formulaRefs';
import type { SubSheetCell } from '@/types/costModel';

const refPosition = (ref: string) => ({
  col: colIndexFromLabel(ref.replace(/\d/g, '')),
  row: parseInt(ref.replace(/\D/g, '')),
});

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24];
const DEFAULT_FONT_SIZE = 11;

/** De editor (SubSheetEditor) voert de opdracht uit op de geselecteerde cellen. */
const sheetAction = (detail: string) => {
  document.dispatchEvent(new CustomEvent('spreadsheet-action', { detail }));
};

export default function SpreadsheetTab() {
  const { t } = useTranslation("ribbon");
  const { t: tGrid } = useTranslation("grid");
  const {
    subSheets, addSubSheet, removeSubSheet, activeSubSheetId, setActiveSubSheet, setActiveContentTab,
  } = useAppStoreFields(
    'subSheets', 'addSubSheet', 'removeSubSheet', 'activeSubSheetId', 'setActiveSubSheet',
    'setActiveContentTab',
  );

  const activeContentTab = useAppStore(s => s.activeContentTab);
  const currency = useAppStore(s => s.schedule.currency);
  const activeSheet = subSheets.find(sheet => sheet.id === activeSubSheetId);
  const canFormat = activeContentTab === 'spreadsheet' && !!activeSheet;

  // De knoppen en keuzelijsten tonen de opmaak van de geselecteerde cellen.
  // Verschilt die per cel, dan staat er niets aan en is de keuzelijst leeg:
  // zo kun je elke keuze (ook de gewone 11px) op de hele selectie zetten.
  const selection = useAppStore(s => s.sheetActiveCell);
  const cells: (SubSheetCell | undefined)[] = [];
  if (canFormat && activeSheet && selection?.sheetId === activeSubSheetId) {
    const a = refPosition(selection.cellRef);
    const b = refPosition(selection.endRef ?? selection.cellRef);
    for (let col = Math.min(a.col, b.col); col <= Math.max(a.col, b.col); col++) {
      for (let row = Math.min(a.row, b.row); row <= Math.max(a.row, b.row); row++) {
        cells.push(activeSheet.cells[`${colLabelFromIndex(col)}${row}`]);
      }
    }
  }
  /** De waarde als alle geselecteerde cellen die delen; null bij verschil. */
  const shared = <T,>(read: (cell?: SubSheetCell) => T): T | null => {
    const first = read(cells[0]);
    return cells.every((cell) => read(cell) === first) ? first : null;
  };
  const allOn = (flag: 'bold' | 'italic') => cells.length > 0 && cells.every((cell) => !!cell?.[flag]);
  const align = shared((cell) => cell?.align);
  const format = shared((cell) => cell?.format ?? 'auto');
  const fontSize = shared((cell) => cell?.fontSize ?? DEFAULT_FONT_SIZE);
  const fontSizes = fontSize === null || FONT_SIZES.includes(fontSize)
    ? FONT_SIZES
    : [...FONT_SIZES, fontSize].sort((a, b) => a - b);

  // Blad openen/aanmaken schakelt óók de content-weergave naar 'spreadsheet',
  // net als de onderbalk — anders raakt de navigatiestatus uit de pas en
  // lijkt er geen weg terug naar de begroting (Data-tab).
  const openSheet = (id: string | null) => {
    setActiveSubSheet(id);
    setActiveContentTab('spreadsheet');
  };

  // Een verwijderd blad komt niet terug met Ongedaan maken: eerst vragen, net
  // als het rechtsklikmenu op de bladtab.
  const deleteSheet = () => {
    if (activeSubSheetId) confirmThen(tGrid('subsheet.deleteConfirm'), () => removeSubSheet(activeSubSheetId));
  };

  return (
    <div className="ribbon-content">
      <div className="ribbon-groups">
        <RibbonGroup label={t('spreadsheet.sheets')}>
          <RibbonButton helpId="sheet.new" icon={sheetAddIcon} label={t('spreadsheet.newSheet')} onClick={() => openSheet(addSubSheet())} />
          <RibbonButton helpId="sheet.delete" icon={sheetDeleteIcon} label={t('spreadsheet.deleteSheet')} onClick={deleteSheet} disabled={!activeSubSheetId} />
          {subSheets.length > 0 && (
            <select
              {...selectHelpProps('sheet.choose')}
              className="ribbon-select ribbon-select-sheet"
              value={activeSubSheetId || ''}
              onChange={(e) => openSheet(e.target.value || null)}
            >
              {/* Geen blad open (je staat in de begroting): een lege keuze, anders
                  toont de lijst het eerste blad alsof dat open is. */}
              {!activeSheet && <option value="" />}
              {subSheets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </RibbonGroup>

        <RibbonGroup label={t('spreadsheet.format')}>
          <RibbonButtonStack>
            <RibbonButton helpId="sheet.bold" icon={textBoldIcon} label={t('spreadsheet.bold')} size="small" disabled={!canFormat}
              active={allOn('bold')} onClick={() => sheetAction('bold')} />
            <RibbonButton helpId="sheet.italic" icon={textItalicIcon} label={t('spreadsheet.italic')} size="small" disabled={!canFormat}
              active={allOn('italic')} onClick={() => sheetAction('italic')} />
          </RibbonButtonStack>
          <RibbonButtonStack>
            <RibbonButton helpId="sheet.alignLeft" icon={textAlignLeftIcon} label={t('spreadsheet.alignLeft')} size="small" disabled={!canFormat}
              active={align === 'left'} onClick={() => sheetAction('align-left')} />
            <RibbonButton helpId="sheet.alignCenter" icon={textAlignCenterIcon} label={t('spreadsheet.alignCenter')} size="small" disabled={!canFormat}
              active={align === 'center'} onClick={() => sheetAction('align-center')} />
            <RibbonButton helpId="sheet.alignRight" icon={textAlignRightIcon} label={t('spreadsheet.alignRight')} size="small" disabled={!canFormat}
              active={align === 'right'} onClick={() => sheetAction('align-right')} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('spreadsheet.number')}>
          <select
            {...selectHelpProps('sheet.numberFormat')}
            className="ribbon-select"
            value={format ?? ''} disabled={!canFormat}
            onChange={(e) => sheetAction(`format-${e.target.value}`)}
          >
            {format === null && <option value="" hidden />}
            <option value="auto">{t('spreadsheet.formatAuto')}</option>
            <option value="number">{t('spreadsheet.formatNumber')}</option>
            <option value="currency">{t('spreadsheet.formatCurrency', { symbol: currencySymbol(currency) })}</option>
            <option value="percentage">{t('spreadsheet.formatPercentage')}</option>
            <option value="text">{t('spreadsheet.formatText')}</option>
          </select>
          <RibbonButtonStack>
            <RibbonButton helpId="sheet.decimalUp" icon={decimalUpIcon} label={t('spreadsheet.decimalUp')} size="small" disabled={!canFormat}
              onClick={() => sheetAction('decimals-up')} />
            <RibbonButton helpId="sheet.decimalDown" icon={decimalDownIcon} label={t('spreadsheet.decimalDown')} size="small" disabled={!canFormat}
              onClick={() => sheetAction('decimals-down')} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('spreadsheet.textSize')}>
          <select
            {...selectHelpProps('sheet.textSize')}
            className="ribbon-select"
            value={fontSize ?? ''} disabled={!canFormat}
            onChange={(e) => sheetAction(`fontsize-${e.target.value}`)}
          >
            {fontSize === null && <option value="" hidden />}
            {fontSizes.map(s => (
              <option key={s} value={s}>{s}px</option>
            ))}
          </select>
        </RibbonGroup>
      </div>
    </div>
  );
}
