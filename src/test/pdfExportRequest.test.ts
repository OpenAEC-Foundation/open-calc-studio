// The PDF export (ribbon and REST) asks Rust for the same as the report preview.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { exportPdf } from '@/services/mcp/apiExports';
import { reportRequestSchedule } from '@/services/print/reportRequest';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/path', () => ({
  tempDir: async () => 'C:/tmp',
  join: async (...parts: string[]) => parts.join('/'),
}));

interface Sent { schedule: Record<string, unknown>; items: Record<string, unknown>[] }
async function sentRequest(): Promise<Sent> {
  await exportPdf({ reportView: 'bouw1', outputPath: 'C:/uit/b.pdf' });
  const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report')!;
  return (call[1] as { request: Sent }).request;
}

const mkSchedule = (extra: Record<string, unknown> = {}) =>
  ({ ...createDefaultSchedule(), name: 'Test', projectName: 'Test', ...extra });

describe('PDF export request', () => {
  beforeEach(() => {
    invoke.mockClear();
    const items = recalculateItems([
      makeCostItem({ id: 'h', rowType: 'chapter', description: 'Beton' }),
      makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, unit: 'm³', quantity: 10 }),
      // Use of a material: 1.05 m³ per m³, no hours.
      makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 2, unit: 'm³', quantity: 10, normQuantity: 1.05, normUnitPrice: 100, resourceType: 'materiaal' }),
    ]);
    useAppStore.setState({ schedule: mkSchedule({ country: 'ES' }), items, documents: [], activeDocumentId: '' });
  });

  it('settlement column: the exported PDF of a Spanish estimate hides it, like the preview', async () => {
    expect((await sentRequest()).schedule.reportShowVerrekenbaar).toBe(false);
  });

  it('hours: the exported PDF gets the hours of the app, so use of a material is no labour', async () => {
    const line = (await sentRequest()).items.find((i) => i.id === 'r')!;
    expect(line.hours).toBe(0);
  });

  it('report date: the preview request carries the chosen report date', () => {
    const sent = reportRequestSchedule(mkSchedule({ reportDate: '2026-03-04' })) as Record<string, unknown>;
    expect(sent.reportDate).toBe('2026-03-04');
  });
});
