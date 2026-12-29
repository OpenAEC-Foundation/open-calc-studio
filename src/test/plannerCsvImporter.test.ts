import { describe, it, expect } from 'vitest';
import { parseCsv } from '@/services/importers/genericTabularImporter';
import { importPlannerCsv, isPlannerCsv } from '@/services/importers/plannerCsvImporter';
import { milestoneText, scheduleNote } from '@/services/importers/plannerNotes';
import { recalculateItems } from '@/services/calculation/calculator';
import type { CostItem } from '@/types/costModel';

const HEADER = ['OPS Task ID', 'WBS', 'Outline Level', 'Name', 'Duration (days)', 'Start', 'Finish', 'Predecessors', 'Task Type',
  'OPS Custom Task Type ID', 'Status', 'Completion (%)', 'Actual Start', 'Actual Finish', 'Critical', 'Total Float', 'Description'];

/** Een CSV zoals de planner hem schrijft: BOM, CRLF, waarden al geciteerd waar nodig. */
const csv = (delimiter: ';' | ',', rows: string[][]) =>
  '﻿' + [HEADER, ...rows].map((row) => row.join(delimiter)).join('\r\n') + '\r\n';

/** Eén rij met alleen de velden die ertoe doen; de rest leeg. */
const row = (fields: { id: string; wbs: string; level: string; name: string; days?: string; start?: string; finish?: string;
  actualStart?: string; actualFinish?: string; description?: string }) =>
  [fields.id, fields.wbs, fields.level, fields.name, fields.days ?? '', fields.start ?? '', fields.finish ?? '', '', 'Task', '',
    '', '0', fields.actualStart ?? '', fields.actualFinish ?? '', 'No', '0', fields.description ?? ''];

// Decimale komma, ';' als scheidingsteken (NL-locale).
const DUTCH = csv(';', [
  row({ id: '1', wbs: '1', level: '1', name: 'Ruwbouw', days: '12,5', start: '2027-03-01', finish: '2027-03-17' }),
  row({ id: '2', wbs: '1.1', level: '2', name: 'Fundering', days: '6,5', start: '2027-03-01', finish: '2027-03-09', description: '"Poeren; stroken"' }),
  row({ id: '3', wbs: '1.2', level: '2', name: 'Casco', days: '6', start: '2027-03-09T13:00', finish: '2027-03-17' }),
  row({ id: '4', wbs: '1.2.1', level: '3', name: '"Wanden; vloeren"', days: '6', start: '2027-03-09T13:00', finish: '2027-03-17' }),
  row({ id: '5', wbs: '1.3', level: '2', name: 'Casco gereed', days: '0', start: '2027-03-17', finish: '2027-03-17', description: 'Oplevering ruwbouw' }),
  row({ id: '6', wbs: '2', level: '1', name: 'Afbouw', days: '3' }),
  row({ id: '7', wbs: '', level: '2', name: 'Schilderwerk', days: '2,5' }),
]);

/** De rijen uit de planning, zonder de opslagen, btw en afronding die de import toevoegt (#330). */
const tasksOf = (items: CostItem[]) => items.filter((i) => !i.rowType.startsWith('staart_'));

describe('planner CSV importer (#155)', () => {
  it('recognises the planner header in both delimiters and not an ordinary estimate CSV', () => {
    expect(isPlannerCsv(parseCsv(DUTCH).headers)).toBe(true);
    expect(isPlannerCsv(parseCsv(csv(',', [])).headers)).toBe(true);
    expect(isPlannerCsv(['﻿ ops task id ', 'Name', 'WBS', 'OUTLINE LEVEL'])).toBe(true);
    expect(isPlannerCsv(parseCsv('Code;Omschrijving;Hoeveelheid\r\n1;Beton;3\r\n').headers)).toBe(false);
    expect(isPlannerCsv(['OPS Task ID', 'WBS', 'Name'])).toBe(false);
  });

  it('builds the tree: chapters, posts, a milestone, depth, parentId and file order', () => {
    const result = importPlannerCsv(parseCsv(DUTCH, 'Nieuwbouw school.csv'));
    expect(result.format).toBe('planner-csv');
    expect(result.schedule.name).toBe('Nieuwbouw school');
    const items = tasksOf(result.items);
    expect(items.map((i) => [i.code, i.rowType, i.depth])).toEqual([
      ['1', 'chapter', 0],
      ['1.1', 'begrotingspost', 1],
      ['1.2', 'chapter', 1],
      ['1.2.1', 'begrotingspost', 2],
      ['1.3', 'tekstregel', 1],
      ['2', 'chapter', 0],
      ['', 'begrotingspost', 1],
    ]);
    const [ruwbouw, fundering, casco, wanden, gereed, afbouw, schilder] = items;
    expect(ruwbouw.parentId).toBeNull();
    expect(fundering.parentId).toBe(ruwbouw.id);
    expect(casco.parentId).toBe(ruwbouw.id);
    expect(wanden.parentId).toBe(casco.id);
    expect(gereed.parentId).toBe(ruwbouw.id);
    expect(afbouw.parentId).toBeNull();
    expect(schilder.parentId).toBe(afbouw.id);
    expect(items.map((i) => i.sortOrder)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(fundering).toMatchObject({ unit: 'post', quantity: 1, description: 'Fundering' });
    expect(gereed.description).toBe(milestoneText('Casco gereed', '2027-03-17'));
    expect(gereed.notes).toBe('Oplevering ruwbouw');
  });

  it('keeps quoted values with the delimiter and writes dates, duration and description in the notes', () => {
    const items = importPlannerCsv(parseCsv(DUTCH)).items;
    expect(items[3].description).toBe('Wanden; vloeren');
    expect(items[1].notes).toBe(`${scheduleNote('2027-03-01', '2027-03-09', 6.5)}\nPoeren; stroken`);
    expect(items[0].notes).toBe(scheduleNote('2027-03-01', '2027-03-17', 12.5));
    // Zonder datums: alleen de duur.
    expect(items[6].notes).toBe(scheduleNote('', '', 2.5));
    expect(items[6].notes).not.toBe('');
  });

  it('reads decimal-point durations from a comma-separated CSV and prefers actual dates', () => {
    const text = csv(',', [
      row({ id: '1', wbs: '1', level: '1', name: '"Work, phase 1"', days: '6.5', start: '2027-01-04', finish: '2027-01-12' }),
      row({ id: '2', wbs: '1.1', level: '2', name: '"Dig, pour"', days: '6.5', start: '2027-01-04', finish: '2027-01-12',
        actualStart: '2027-01-05', actualFinish: '2027-01-13' }),
      row({ id: '3', wbs: '1.2', level: '2', name: 'Handover', start: '2027-01-12', finish: '2027-01-12' }),
    ]);
    const data = parseCsv(text);
    expect(isPlannerCsv(data.headers)).toBe(true);
    const items = tasksOf(importPlannerCsv(data).items);
    expect(items.map((i) => i.rowType)).toEqual(['chapter', 'begrotingspost', 'tekstregel']);
    expect(items[1].description).toBe('Dig, pour');
    expect(items[1].notes).toBe(scheduleNote('2027-01-05', '2027-01-13', 6.5));
    expect(items[2].description).toBe(milestoneText('Handover', '2027-01-12'));
  });

  it('falls back to the WBS code for a missing name or outline level and skips empty rows', () => {
    const text = csv(';', [
      row({ id: '1', wbs: '1', level: '', name: 'Hoofd', days: '4' }),
      row({ id: '2', wbs: '1.1', level: '', name: '', days: '4' }),
      row({ id: '3', wbs: '', level: '2', name: '', days: '1' }),
    ]);
    const items = tasksOf(importPlannerCsv(parseCsv(text)).items);
    expect(items.map((i) => [i.rowType, i.description, i.depth])).toEqual([['chapter', 'Hoofd', 0], ['begrotingspost', '1.1', 1]]);
    expect(items[1].parentId).toBe(items[0].id);
  });

  it('keeps every total at 0 after recalculation', () => {
    const items = recalculateItems(importPlannerCsv(parseCsv(DUTCH)).items);
    expect(tasksOf(items).length).toBe(7);
    for (const item of items) expect(item.total ?? 0).toBe(0);
  });

  it('reports the summary, unreadable durations and an empty file', () => {
    const result = importPlannerCsv(parseCsv(DUTCH));
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('Tasks: 7.');
    expect(result.warnings[0]).toContain('Chapters: 3,');
    expect(result.warnings[0]).toContain('items: 3.');

    const odd = importPlannerCsv(parseCsv(csv(';', [row({ id: '1', wbs: '1', level: '1', name: 'Vreemd', days: 'veel' })])));
    expect(odd.items[0]).toMatchObject({ rowType: 'begrotingspost', notes: '' });
    expect(odd.warnings[1]).toBe('Tasks with a duration that could not be read: 1.');

    const empty = importPlannerCsv(parseCsv(csv(';', [])));
    expect(tasksOf(empty.items)).toHaveLength(0);
    expect(empty.warnings).toEqual(['No tasks were found in this CSV.']);
  });
});
