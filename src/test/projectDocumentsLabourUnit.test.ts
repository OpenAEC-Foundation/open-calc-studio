// Spanish project documents: the unit of labour that comes from a norm.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { loadLocale } from '@/i18n/config';
import { makeReportContext } from '@/i18n/reportI18n';
import { buildProjectDocument } from '@/services/report/projectDocuments';

const s = () => useAppStore.getState();

describe('project documents: labour unit', () => {
  beforeAll(async () => { await loadLocale('es'); });

  beforeEach(() => {
    s().resetSchedule();
    s().setItems([]);
    s().setSchedule({ country: 'ES', currency: 'EUR' });
    const chapter = s().addChapter(null);
    const post = s().addItem(chapter);
    s().updateItem(post, 'quantity', 10);
    // Material with its own wage on a norm: 3 units × 0.4 hour.
    const line = s().addRegel(post);
    s().updateItem(line, 'description', 'Arena');
    s().updateItem(line, 'resourceType', 'materiaal');
    s().updateItem(line, 'quantity', 3);
    s().updateItem(line, 'normUnitPrice', 15.5);
    s().updateItem(line, 'normQuantity', 0.4);
    s().updateItem(line, 'laborPrice', 25);
  });

  it('labour that comes from a norm is in hours (h), not in pieces (u)', () => {
    const ctx = makeReportContext('es', 'ES');
    expect(ctx.unit('uur')).toBe('h');
    expect(ctx.unit('st')).toBe('u');
    const just = buildProjectDocument('justificacionPrecios', s().items, s().schedule, ctx);
    const labour = just.rows.find((r) => r.cells[2] === 'Arena · Mano de obra')!;
    expect(labour.cells[3]).toBe('0,120');
    expect(labour.cells[1]).toBe('h');

    const list = buildProjectDocument('listadoRecursos', s().items, s().schedule, ctx);
    const inList = list.rows.find((r) => r.cells[2] === 'Arena' && r.cells[3] === '1,20')!;
    expect(inList.cells[1]).toBe('h');
  });
});
