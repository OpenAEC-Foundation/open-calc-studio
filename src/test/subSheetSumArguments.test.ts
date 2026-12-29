import { describe, expect, it } from 'vitest';
import { recalcSheetCells } from '@/state/slices/subSheetSlice';
import type { SubSheetCell } from '@/types/costModel';

// SUM takes loose cells, numbers and calculations too, as in Excel, not only one range.
const base = { A1: '2', A2: '3', A3: '4', B1: '10', C1: 'text', D1: '=1/0' };
const outcome = (formula: string, extra: Record<string, string> = {}) =>
  recalcSheetCells(Object.fromEntries(Object.entries({ ...base, ...extra, Z9: formula })
    .map(([ref, value]) => [ref, { value } as SubSheetCell]))).Z9.computed;

describe('what SUM adds up', () => {
  it.each([
    ['=SUM(A1+A2)', 5], ['=SUM(A1;A2)', 5], ['=SUM(A1,A2)', 5], ['=SUM(A1)', 2],
    ['=SUM(A1:A3;B1)', 19], ['=sum( $A$1 : A3 , B1 )', 19], ['=SOM(A1;A2)', 5],
    ['=SUM((A1+A2)*2;B1)', 20], ['=SUM(SUM(A1:A2);SOM(A3;B1))', 19],
    ['=B1-SUM(A1;A2)*2+A3', 4], ['=A3-SUM(A1:A2)', -1], ['=SUM(A1;)', 2],
  ])('%s = %d', (formula, value) => expect(outcome(formula)).toBe(value));
});

describe('a comma in a number', () => {
  it.each([
    ['=SUM(1,5;A1)', 3.5], ['=SOM(A1*1,5)', 3], ['=SUM(1.5,A1)', 3.5], ['=SUM(A1,5)', 7], ['=SUM(10, 20)', 30],
  ])('%s = %d', (formula, value) => expect(outcome(formula)).toBe(value));

  it.each(['=SUM(10,20)', '=SUM(1,2,3)', '=SUM(A1*1,05)'])('%s can mean two things, so no outcome', (formula) => {
    expect(outcome(formula)).toBeUndefined();
  });
});

describe('text and errors', () => {
  it('skips a loose cell with text, but not text in a calculation', () => {
    expect(outcome('=SUM(A1;C1)')).toBe(2);
    expect(outcome('=SUM(A1+C1)')).toBeUndefined();
  });

  it.each(['=SUM(A1;D1)', '=SUM()', '=SUM(A1:A2*2)', '=SUM(A1', '=SUM(A1;A2))', '=XSUM(A1;A2)', '=SUM(A1;foo)'])('%s has no outcome', (formula) => {
    expect(outcome(formula)).toBeUndefined();
  });
});

it('follows formulas in every part and finds a circle', () => {
  expect(outcome('=SUM(1/E1;F1)', { E1: '=F1-3', F1: '=G1', G1: '=5' })).toBe(5.5);
  expect(outcome('=SUM(A1;E1)', { E1: '=Z9' })).toBeUndefined();
});
