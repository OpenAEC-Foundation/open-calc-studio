import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { composeIfcx, IfcxTooComplexError } from '@/services/ifc/ifcxCompose';
import { extractStructure } from '@/services/ifc/ifcStructure';
// @ts-expect-error plain JavaScript without types
import { executeTool } from '../../server/tools.mjs';

const LEVELS = 60;
const twice = (field: 'children' | 'inherits') => [
  ...Array.from({ length: LEVELS }, (_, i) => ({ path: `n${i}`, attributes: { a: i }, [field]: { x: `n${i + 1}`, y: `n${i + 1}` } })),
  // For `inherits` the last one refers back: only a circle has to be worked out again every time.
  { path: `n${LEVELS}`, attributes: {}, ...(field === 'inherits' ? { inherits: { back: 'n0' } } : {}) },
];

describe('an IFCX file whose nodes refer to each other too often', () => {
  for (const field of ['children', 'inherits'] as const) {
    it(`stops soon for ${field}, in the reader, the structure view and the service`, () => {
      const start = performance.now();
      expect(() => composeIfcx(twice(field))).toThrow(IfcxTooComplexError);
      const flat = [...twice(field), { path: 'p', children: { k: 'n0' } }];
      expect(extractStructure('x.ifcx', JSON.stringify({ data: flat })).error).toContain('too complex');
      const file = JSON.parse(readFileSync(path.resolve(process.cwd(), 'src/test/fixtures/ifcx/full-project-2026.52.0.ifcx'), 'utf8'));
      file.data.push(...twice(field));
      let code; try { executeTool('get_project_totals', { project: file }); } catch (error) { code = (error as { code: string }).code; }
      expect(code).toBe('INPUT_TOO_COMPLEX');
      expect(performance.now() - start).toBeLessThan(12000);
    });
  }

  it('stops when a large nested node is used in many places', () => {
    const big = { children: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`c${i}`, { attributes: {} }])) };
    const users = Array.from({ length: 2000 }, (_, i) => ({ path: `u${i}`, children: { s: 'shared' } }));
    expect(() => composeIfcx([{ path: 'shared', children: { big } }, ...users])).toThrow(IfcxTooComplexError);
  });
});

describe('ordinary IFCX files stay the same', () => {
  it('types that inherit from each other along many ways are worked out once', () => {
    const types = Array.from({ length: LEVELS }, (_, i) => ({ path: `t${i}`, attributes: { [`a${i}`]: i, own: i }, inherits: { x: `t${i + 1}`, y: `t${i + 1}` } }));
    const roots = composeIfcx([...types, { path: `t${LEVELS}`, attributes: { last: true } }]);
    expect(roots[0].attributes).toMatchObject({ a0: 0, a59: 59, own: 0, last: true });
    expect(roots[1].attributes).toMatchObject({ a1: 1, own: 1, last: true });
    expect(roots[1].attributes).not.toHaveProperty('a0');
    expect(roots[0].attributes).not.toBe(roots[1].attributes);
  });

  it('an old export with a very large nested tree still opens', () => {
    const items = Object.fromEntries(Array.from({ length: 600000 }, (_, i) => [`c${i}`, {}]));
    const [root] = composeIfcx([{ path: 'project', children: { schedule: { children: items } } }]);
    expect(Object.keys(root.children!.schedule.children!)).toHaveLength(600000);
  });

  it('a type shared by many elements is written out for each of them', () => {
    const type = { path: 'type', attributes: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, i])), children: { body: 'body' } };
    const elements = Array.from({ length: 20000 }, (_, i) => ({ path: `e${i}`, inherits: { t: 'type' }, children: { body: 'body' }, attributes: { own: i } }));
    const roots = composeIfcx([type, { path: 'body', attributes: { b: 1 } }, ...elements]);
    expect(roots).toHaveLength(20001);
    expect(roots[20000]).toMatchObject({ path: 'e19999', attributes: { p49: 49, own: 19999 }, children: { body: { attributes: { b: 1 } } } });
  });

  it('a circle ends at the node it started from, and a shared node appears on both sides', () => {
    const roots = composeIfcx([
      { path: 'r', children: { a: 'a', b: 'b' } }, { path: 'a', children: { s: 's', up: 'r' } }, { path: 'b', children: { s: 's' } },
      { path: 's', attributes: { v: 1 }, inherits: { i: 'i' } }, { path: 'i', attributes: { w: 2 }, inherits: { back: 's' } },
    ]);
    // `r` is a child itself here, so only `i`, which is no child of anything, is left as a root.
    expect(roots).toEqual([{ path: 'i', attributes: { v: 1, w: 2 } }]);
    const [top] = composeIfcx([
      { path: 'r', children: { a: 'a', b: 'b' } }, { path: 'a', children: { s: 's' } }, { path: 'b', children: { s: 's' } },
      { path: 's', attributes: { v: 1 }, inherits: { i: 'i' }, children: { again: 'a' } }, { path: 'i', attributes: { w: 2 }, inherits: { back: 's' } },
    ]);
    expect(top.children!.a.children!.s).toEqual({ path: 's', attributes: { v: 1, w: 2 } });
    expect(top.children!.b.children!.s).toEqual({ path: 's', attributes: { v: 1, w: 2 }, children: { again: { path: 'a', attributes: {} } } });
  });
});
