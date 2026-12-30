// knownbugs 265: een gekoppeld totaal gaat naar 0 als de laatste meting weg is, en alleen dan.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyQuantityLink } from '@/services/quantity/quantitySourceActions';
import { syncLinkedQuantities } from '@/services/quantity/syncLinkedQuantities';
import type { SavedPdfMeasurement } from '@/types/pdfWorkspace';
import { freshEstimate, run, store } from './commandsHelper';

const length = (id: string, value: number): SavedPdfMeasurement => ({ id, label: id, type: 'length', page: 1, points: [{ x: 0, y: 0 }, { x: value, y: 0 }], mmPerPoint: 1000, value, origin: 'open-calc-studio' });
const drawing = (measurements: SavedPdfMeasurement[]) => store().setSchedule({ pdfWorkspace: { version: 1, activeSourceId: 'pdf',
  sources: [{ id: 'pdf', fileName: 'Plan.pdf', dataBase64: 'JVBERi0=', pageScales: { '1': 1000 }, measurements }] } });
const SUM = { source: 'pdf', measurementId: '__sum__', kind: 'sum-length' } as const;
let post: string, row: string;
const item = (id = row) => store().items.find(entry => entry.id === id)!;

beforeEach(() => {
  freshEstimate();
  post = store().addItem(store().addChapter(null));
  row = store().addRegel(post);
  store().updateItem(row, 'normUnitPrice', 10);
});

describe('totaal van alle PDF-metingen', () => {
  it('de laatste meting verwijderen maakt het totaal 0; ongedaan maken en opnieuw volgen', async () => {
    drawing([length('a', 2), length('b', 3)]);
    applyQuantityLink(row, SUM, 5, 'link');
    await run('drawing.removeMeasurement', { id: 'pdf', measurementId: 'a' });
    expect(item()).toMatchObject({ quantity: 3, total: 30 });
    const steps = store().undoStack.length;
    await run('drawing.removeMeasurement', { id: 'pdf', measurementId: 'b' });
    expect(item()).toMatchObject({ quantity: 0, total: 0, quantityLink: SUM });
    expect(store().undoStack).toHaveLength(steps + 1);
    await run('edit.undo');
    expect(item()).toMatchObject({ quantity: 3, total: 30 });
    await run('edit.redo');
    expect(item()).toMatchObject({ quantity: 0, total: 0 });
  });

  it('ook als de tekening met de laatste metingen weggaat; een koppeling met een losse meting houdt haar waarde', async () => {
    const single = store().addRegel(post);
    drawing([length('a', 2)]);
    applyQuantityLink(row, SUM, 2, 'link');
    applyQuantityLink(single, { source: 'pdf', measurementId: 'a', kind: 'length' }, 2, 'link');
    await run('drawing.remove', { id: 'pdf' });
    expect(item().quantity).toBe(0);
    expect(item(single).quantity).toBe(2);
  });

  it('een meetregel met het totaal gaat mee', async () => {
    drawing([length('a', 2)]);
    store().setMeasurementLines(post, [{ id: 'm', description: '', count: null, length: 2, width: null, height: null, link: { ...SUM, field: 'length' } }]);
    expect(item(post).quantity).toBe(2);
    await run('drawing.removeMeasurement', { id: 'pdf', measurementId: 'a' });
    expect(item(post).measurementLines![0].length).toBe(0);
    expect(item(post).quantity ?? 0).toBe(0);
  });

  it('een begroting waarin de metingen al weg waren, verandert niet bij openen', () => {
    drawing([]);
    store().updateItem(row, 'quantity', 7); store().updateItem(row, 'quantityLink', SUM);
    const before = store().items;
    syncLinkedQuantities(); // wat de app na het openen doet
    expect(store().items).toBe(before);
    expect(item().quantity).toBe(7);
  });
});
