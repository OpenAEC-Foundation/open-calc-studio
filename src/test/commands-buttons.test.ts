import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addRowAtCursor, placeAtCursor, redoHere, runCommand, undoHere } from '@/commands/buttons';
import { leftOut } from '@/commands/list';
import type { NewRowKind } from '@/commands/rowFields';
import catalogue from '@/services/mcp/desktopActions.json';
import { freshEstimate, run, store } from './commandsHelper';

// The screen runs the same commands as an assistant (#236). What the commands do is tested in the other files.

/**
 * What the screen still does without a command, per file. This list only gets shorter: a new button runs a command
 * (runCommand in src/commands/buttons.ts), and a file that is done goes off the list.
 */
const STILL_WITHOUT: Record<string, string[]> = {
  'components/backstage/Backstage.tsx': ['setCompanyInfo', 'setItems', 'setSchedule', 'updateDocument'],
  'components/grid/CodePickerModal.tsx': ['addCustomCode', 'removeCustomCode'],
  'components/execution/ExecutionView.tsx': ['addChapter', 'addItem', 'pushHistory', 'setReportView', 'setSchedule', 'updateDocument', 'updateItems'],
  'components/execution/entryKeys.ts': ['redo', 'setItems', 'undo'],
  'components/execution/orderActions.ts': ['pushHistory', 'setSchedule', 'updateDocument', 'updateItems'],
  'components/grid/CostGrid.tsx': ['addItem', 'insertRegelBelow', 'moveItems', 'pushHistory', 'setGridZoom', 'toggleCollapse', 'updateItem'],
  'components/grid/FindReplaceDialog.tsx': ['pushHistory', 'toggleCollapse', 'updateItem', 'updateItems'],
  'components/grid/GridTotals.tsx': ['updateSettings'],
  'components/grid/MeasurementLinesBlock.tsx': ['pushHistory', 'setMeasurementLines', 'toggleMeasurementLines', 'updateItem'],
  'components/grid/SubSheetBorderPicker.tsx': ['setSubSheetSelectionBorders'],
  'components/grid/SubSheetEditor.tsx': ['redoSpreadsheet', 'setSubSheetCell', 'setSubSheetCellValues', 'setSubSheetCells', 'setSubSheetColumnWidth', 'setSubSheetZoomLevel', 'undoSpreadsheet'],
  'components/grid/SubSheetRowContextMenu.tsx': ['setSubSheetRowColor'],
  'components/grid/SubSheetTabBar.tsx': ['addSubSheet', 'renameSubSheet'],
  'components/grid/WpCalcBottomPanel.tsx': ['addMarkup', 'deleteItem', 'moveMarkup', 'prorateUrenByTariefGroep', 'prorateUrenTotal', 'pushHistory', 'setItems', 'updateDocument', 'updateItem', 'updateTarieven'],
  // Pasting and filling cells: like typing in the grid (useGridEditing), with the question about measurement lines.
  'components/grid/gridCellActions.ts': ['pushHistory', 'updateItems'],
  'components/grid/hourLineChoice.ts': ['updateItem'],
  'components/grid/useGridEditing.ts': ['addRegel', 'prorateUrenForChapter', 'pushHistory', 'updateItem'],
  'components/grid/useGridNavigation.ts': ['copyItems', 'pushHistory', 'updateItem', 'updateItems'],
  'components/help/HelpTutorial.tsx': ['removeDocument', 'updateSettings'],
  'components/layout/FileTabBar.tsx': ['removeDocument'],
  'components/layout/StatusBar.tsx': ['setActiveBranch', 'setGridZoom', 'setUiZoom', 'stepUiZoom'],
  'components/layout/WorkspaceLayoutBar.tsx': ['applyWorkspaceLayout', 'deleteWorkspaceLayout', 'saveWorkspaceLayout'],
  'components/layout/WorkspaceNavigation.tsx': ['addSubSheet'],
  'components/library/ResourcePicker.tsx': ['addChapter', 'addItem', 'addRegel', 'pushHistory', 'updateItem'],
  'components/mobile/MobileWorkspace.tsx': ['addChapter', 'addItem', 'addSubSheet', 'deleteItem', 'insertRegelBelow', 'pushHistory', 'setSubSheetCell', 'updateDocument', 'updateItem'],
  'components/mobile/mobileDraft.ts': ['addDocument', 'setCompanyInfo', 'setSnapshots', 'setSubSheets'],
  'components/offerte/OfferteView.tsx': ['updateDocument'],
  'components/panels/PropertiesPanel.tsx': ['pushHistory', 'updateItem'],
  'components/panels/structureTree/useTreeDrag.ts': ['toggleCollapse'],
  'components/recipes/CostRecipeDialog.tsx': ['addBranch', 'pushHistory', 'setItems', 'toggleBranchesEnabled', 'updateDocument'],
  'components/report/CompanyDetailsCard.tsx': ['setCompanyInfo', 'updateDocument'],
  'components/report/ContractSettings.tsx': ['setSchedule', 'updateDocument'],
  'components/report/MeasurementSettings.tsx': ['pushHistory', 'setSchedule', 'updateDocument'],
  'components/report/ProjectInfoSettings.tsx': ['pushHistory', 'setSchedule', 'updateDocument'],
  'components/report/ReportLogoSettings.tsx': ['setCompanyInfo', 'updateDocument'],
  'components/report/ReportPreview.tsx': ['setSchedule', 'toggleReportShowQuantities'],
  'components/review/OfferComparison.tsx': ['setSchedule', 'updateDocument'],
  'components/ribbon/HomeTab.tsx': ['pushHistory', 'setItems', 'updateDocument'],
  'components/ribbon/OfferteTab.tsx': ['createSnapshot'],
  'components/ribbon/RapportageTab.tsx': ['setPageOrientation', 'setPageSize', 'setReportShowChanges', 'setReportView', 'setSchedule', 'toggleReportShowQuantities', 'updateDocument'],
  'components/ribbon/SpreadsheetTab.tsx': ['addSubSheet'],
  'components/ribbon/TekstopmaakTab.tsx': ['pushHistory', 'updateItems'],
  'components/settings/SettingsDialog.tsx': ['updateSettings'],
  'components/viewers/PdfViewer.tsx': ['setPdfPage', 'setSchedule', 'updateDocument'],
  'components/wizard/CalculationWizard.tsx': ['addChapter', 'addItem', 'pushHistory', 'setSchedule', 'updateDocument', 'updateItem'],
  'components/wizard/WizardModal.tsx': ['pushHistory', 'setItems', 'updateDocument'],
  'hooks/useFileOperations.ts': ['addDocument', 'setCompanyInfo', 'updateDocument', 'updateSettings'],
};

const read = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const files = (root: string) => readdirSync(root, { recursive: true, encoding: 'utf8' }).map(file => `${root}/${file.replace(/\\/g, '/')}`).filter(file => /\.tsx?$/.test(file));

describe('the screen', () => {
  it('changes nothing that has a command without that command', () => {
    const commands = files('src/commands').filter(file => !file.endsWith('/buttons.ts')).map(read).join('\n');
    // Selecting a row or opening a part of the screen is pointing; an assistant has commands for it, a mouse does not need them.
    const pointing = ['revealItem', 'setActiveContentTab', 'setActiveSubSheet', 'setActiveDocument', 'openDialog', 'closeDialog', 'openReviewItem', 'setReviewFilter'];
    // These change the estimate from below; the command that is meant goes with an undo step and the mark for unsaved work.
    const below = ['setItems', 'pushHistory', 'updateDocument', 'setSubSheets', 'setSnapshots'];
    const guarded = Object.keys(catalogue.actions).filter(action => !pointing.includes(action) && !action.startsWith('get') && (below.includes(action)
      || (leftOut[action] ?? '').startsWith('the same as ') || (!(action in leftOut) && new RegExp(`\\.${action}\\(`).test(commands))));
    expect(guarded).toEqual(expect.arrayContaining(['deleteItems', 'addRegel', 'undo', 'setSchedule', 'setItems', 'pasteItems']));
    // As a member, or by name from the store: .undo, { undo }, 'undo'. Not a text such as t('undo'), or the name of a command.
    const uses = (text: string, action: string) => new RegExp(`\\.${action}\\b(?![.'"])|(?<!\\bt\\w*\\(|\\w)['"]${action}['"]`).test(text);
    const found = Object.fromEntries([...files('src/components'), ...files('src/hooks')].flatMap(file => {
      const text = read(file), actions = guarded.filter(action => uses(text, action));
      return actions.length ? [[file.replace(/^src\//, ''), actions.sort()]] : [];
    }));
    expect(found).toEqual(STILL_WITHOUT);
  });
});

describe('what the cursor means', () => {
  beforeEach(() => { freshEstimate(); });

  /** A chapter with two items, the first with a resource, a control item with a resource, and a text. */
  async function estimate() {
    const { rows: [chapter] } = await run('row.add', { rows: [{ kind: 'chapter', children: [
      { kind: 'item', children: [{ kind: 'resource' }, { kind: 'controlItem', children: [{ kind: 'resource' }] }, { kind: 'text' }] }, { kind: 'item' },
    ] }] });
    const [item, second] = chapter.children, [resource, control, text] = item.children;
    return { chapter: chapter.id, item: item.id, second: second.id, resource: resource.id, control: control.id, inControl: control.children[0].id, text: text.id };
  }

  it('gives a new row its place', async () => {
    const at = await estimate();
    const place = (kind: NewRowKind, id: string | null) => {
      const found = placeAtCursor(kind, id);
      return found && [found.parentId, found.afterId];
    };
    expect([place('chapter', at.inControl), place('chapter', null)]).toEqual([[undefined, at.chapter], [undefined, undefined]]);
    expect([place('item', at.chapter), place('item', at.inControl), place('item', at.item), place('item', null)])
      .toEqual([[at.chapter, undefined], [at.chapter, at.item], [at.chapter, at.item], [undefined, undefined]]);
    expect([place('controlItem', at.item), place('controlItem', at.inControl), place('controlItem', at.chapter), place('controlItem', null)])
      .toEqual([[at.item, undefined], [at.item, at.control], null, null]);
    expect([place('resource', at.item), place('resource', at.inControl), place('resource', at.text), place('resource', at.chapter)])
      .toEqual([[at.item, undefined], [at.control, at.inControl], [at.item, at.text], [at.second, undefined]]);
    expect([place('text', at.chapter), place('text', at.resource), place('text', null)]).toEqual([[at.chapter, undefined], [at.item, at.resource], null]);
    expect([place('blankLine', at.resource), place('blankLine', at.chapter), place('blankLine', null)]).toEqual([[at.item, at.resource], [undefined, at.chapter], null]);
  });

  it('puts a resource where the + of the grid puts it, wherever the cursor is', async () => {
    const shape = () => store().items.map(({ rowType, depth, sortOrder, description }) => ({ rowType, depth, sortOrder, description }));
    const ids = Object.values(await estimate());
    for (const id of [...ids, null]) {
      const before = store().items;
      addRowAtCursor('resource', id, 'step');
      const byCommand = shape();
      store().setItems(before);
      store().insertRegelBelow(id);
      expect(byCommand).toEqual(shape());
      store().setItems(before);
    }
  });

  it('adds a row in one step with the text of the button, before it returns', async () => {
    const { item } = await estimate();
    const { length } = store().undoStack, rows = store().items.length;
    addRowAtCursor('resource', item, 'New line');
    expect(store().items).toHaveLength(rows + 1);
    expect(store().undoStack).toHaveLength(length + 1);
    expect(store().undoStack[length].description).toBe('New line');
    undoHere();
    expect(store().items).toHaveLength(rows);
    redoHere();
    expect(store().items).toHaveLength(rows + 1);
  });

  it('undoes in the spreadsheet that is open', async () => {
    const { id } = await run('sheet.add', { name: 'Sheet' });
    await run('sheet.show', { id });
    await run('sheet.setCells', { id, cells: { A1: 'one' } });
    const { items } = store();
    const cell = () => store().subSheets.find(sheet => sheet.id === id)!.cells.A1?.value;
    undoHere();
    expect(cell() || undefined).toBeUndefined();
    redoHere();
    expect(cell()).toBe('one');
    expect(store().items).toBe(items);
  });

  it('shows why a command was refused, and does not throw', async () => {
    const shown = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await runCommand('row.remove', { ids: ['nope'] })).toBeUndefined();
    expect(shown).toHaveBeenCalledWith(expect.stringContaining('there is no row nope'));
    shown.mockRestore(); logged.mockRestore();
  });
});
