import { describe, expect, it } from 'vitest';
import { rank } from '@/commands/rank';

// The tests of rank.rs in OpenAEC-Blueprint (crates/openaec-command), so that the two stay the same (#236).
const SOME = [
  ['task.add', 'Create tasks.'],
  ['task.delete', 'Delete tasks with everything below them.'],
  ['project.move', 'Shift every date of the plan.'],
  ['calendar.update', 'Change calendars.', 'holiday', 'day off'],
  ['layer.newLayer', 'Layer…'],
  ['view.zoom', 'Zoom the chart.'],
].map(([id, description, ...keywords]) => ({ id, description, keywords }));
const best = (search: string) => rank(SOME, search).map(entry => entry.id);

describe('the search of the OpenAEC apps', () => {
  it('finds other forms and words that mean the same', () => {
    expect(best('adding a task')[0]).toBe('task.add');
    expect(best('remove tasks')[0]).toBe('task.delete');
    expect(best('postpone the plan')[0]).toBe('project.move');
    expect(best('new layer')[0]).toBe('layer.newLayer');
  });
  it('finds a command by its search words, and not every word has to match', () => {
    expect(best('holidays')[0]).toBe('calendar.update');
    expect(best('public holiday in may')[0]).toBe('calendar.update');
  });
  it('answers nothing when nothing matches', () => {
    for (const search of ['zebra', '', 'the of', 'één ß 層']) expect(best(search)).toEqual([]);
    expect(rank([], 'task')).toEqual([]);
  });
});
