import { describe, expect, it } from 'vitest';
import { recalcSheetCells } from '@/state/slices/subSheetSlice';
import type { SubSheetCell } from '@/types/costModel';

// A range that is larger than the sheet walks only the cells that exist. The outcome must be that of the full walk.
const sheet = (values: Record<string, string>) =>
  recalcSheetCells(Object.fromEntries(Object.entries(values).map(([ref, value]) => [ref, { value } as SubSheetCell])));
/** The same sheet with every other cell of A1:C40 present and empty, so the small range is walked in full. */
const padded = (values: Record<string, string>) => {
  const all: Record<string, string> = {};
  for (const col of 'ABC') for (let row = 1; row <= 40; row++) all[`${col}${row}`] = '';
  return sheet({ ...all, ...values });
};

it('SUM over millions of rows is quick', () => {
  const started = performance.now();
  expect(sheet({ A1: '5', A3000000: '7', B1: '=SUM(A1:A3000000)', B2: '=SUM(A1:A99999999999999)', B3: '=SUM(C1:ZZZZZZ9)' }))
    .toMatchObject({ B1: { computed: 12 }, B2: { computed: 12 }, B3: { computed: 0 } });
  expect(performance.now() - started).toBeLessThan(2000);
});

describe('the same outcome as walking every cell', () => {
  const cases: Record<string, Record<string, string>> = {
    'blanks and text': { A1: '2', A4: 'text', A5: ' ', A6: '3,5', B9: '4', E1: '=SUM(A1:C40)' },
    'a rounding order that matters': { C2: '0,1', A7: '10000000000000000', A2: '0,3', B3: '-10000000000000000', A40: '0,7', E1: '=SUM(A1:C40)' },
    'a reversed and absolute range': { A2: '1', C40: '2', E1: '=SUM($C$40:A1)' },
    'a cell outside the range': { A1: '1', A2: '2', B2: '4', C3: '8', E1: '=SUM(A2:B40)' },
    'formulas in the range, also chained': { A1: '1', A2: '=A1*2', A3: '=A2*2', B1: '=SUM(A1:A3)', E1: '=SUM(A1:C40)' },
    'an error in the range': { A1: '1', A3: '=1/0', E1: '=SUM(A1:C40)', E2: '=E1+1' },
    'text through a formula': { A1: 'abc', A2: '=A1+1', E1: '=SUM(A1:C40)' },
    'a range that holds the formula itself': { A1: '1', B1: '=SUM(A1:C40)' },
    'a circle through the range': { A1: '=E1', A2: '3', E1: '=SUM(A1:C40)', E2: '=SUM(A2:C40)' },
    'nothing filled': { E1: '=SUM(A1:C40)' },
    'more than one range': { A1: '1', B2: '2', E1: '=SOM(A1:A40)*2+SUM(B1:C40)' },
  };
  for (const [name, values] of Object.entries(cases)) {
    it(name, () => {
      const few = sheet(values), full = padded(values);
      for (const ref of Object.keys(values)) expect(few[ref], ref).toEqual(full[ref]);
    });
  }
});
