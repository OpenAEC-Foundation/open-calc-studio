import { describe, it, expect } from 'vitest';
import { parseIfcx } from '@ifc-lite/ifcx';
import { generateIfcxJson } from '@/services/ifc/ifcxJsonGenerator';
import { generateOpenaecIfcx } from '@/services/ifc/openaecIfcxGenerator';
import { importIfcx } from '@/services/importers/ifcxImporter';
import { composeIfcx } from '@/services/ifc/ifcxCompose';
import { extractStructure } from '@/services/ifc/ifcStructure';
import { analyzeIfcxFolder } from '@/services/ifc/ifcxFolder';
import { makeCostItem } from '@/services/importers/core';
import { createDefaultSchedule } from '@/data/defaultBudget';
import type { CostItem, OfferteDocument } from '@/types/costModel';
import { ifcxNode } from './helpers/ifcxNodes';

/** #136: de kosten-IfcX moet leesbaar zijn voor andere IFC5-lezers, en oude Calc-bestanden blijven werken. */

function budget(): CostItem[] {
  const chapter = makeCostItem({ parentId: null, sortOrder: 0, depth: 0, rowType: 'chapter', code: '01', description: 'Grondwerk' });
  const post = makeCostItem({ parentId: chapter.id, sortOrder: 0, depth: 1, rowType: 'begrotingspost', code: '01.01', description: 'Ontgraven', unit: 'm³', quantity: 10, unitPrice: 5, total: 50 });
  const regel = makeCostItem({ parentId: post.id, sortOrder: 0, depth: 2, rowType: 'regel', code: '', description: 'Graafmachine', unit: 'm³', quantity: 10, materialPrice: 5, unitPrice: 5, total: 50 });
  // Gelijke code naast elkaar: de kindnaam krijgt een achtervoegsel, het pad blijft uniek.
  const twin = makeCostItem({ parentId: chapter.id, sortOrder: 1, depth: 1, rowType: 'begrotingspost', code: '01.01', description: 'Afvoeren', unit: 'm³', quantity: 10, unitPrice: 2, total: 20 });
  const chapter2 = makeCostItem({ parentId: null, sortOrder: 1, depth: 0, rowType: 'chapter', code: '02', description: 'Funderingen' });
  return [chapter, post, regel, twin, chapter2];
}

const schedule = () => ({ ...createDefaultSchedule(), name: 'IFC5 test', projectName: 'Villa / Den Haag' });
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

describe('#136 kosten-IfcX in IFC5-vorm', () => {
  it('ifc-lite leest het bestand en vindt project, schema en alle posten', async () => {
    const items = budget();
    const parsed = await parseIfcx(bytes(generateIfcxJson(schedule(), items)));
    expect(parsed.entityCount).toBe(items.length + 2);
    const types = [...parsed.pathToId.values()].map((id) => parsed.entities.getTypeName(id).toLowerCase());
    expect(types.filter((t) => t === 'ifccostitem')).toHaveLength(items.length);
    expect(types).toContain('ifcproject');
    expect(types).toContain('ifccostschedule');
  });

  it('schrijft een IFC5-header, platte knopen en paden zonder /', () => {
    const doc = JSON.parse(generateIfcxJson(schedule(), budget()));
    expect(doc.header).toMatchObject({ ifcxVersion: 'ifcx_alpha', dataVersion: '1.0.0', author: 'Open Calc Studio' });
    expect(doc.data).toHaveLength(budget().length + 2);
    const paths = doc.data.map((n: { path: string }) => n.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const node of doc.data) {
      expect(node.path).not.toContain('/');
      expect(node).not.toHaveProperty('inherits');
      expect(node.attributes['bsi::ifc::class'].code).toMatch(/^Ifc/);
      for (const child of Object.values(node.children ?? {})) expect(paths).toContain(child);
    }
    const chapter = ifcxNode(doc, 'CostSchedules', '01');
    expect(Object.keys(chapter.children!)).toEqual(['01.01', '01.01_2']);
  });

  it('de offerte wordt een eigen knoop onder het project', async () => {
    const offerte = { offerteNummer: 'Q-1', offerteDatum: '2026-12-04', geldigheid: 30, type: 'aanneming', voorwaarden: 'Zie bijlage' } as unknown as OfferteDocument;
    const json = generateIfcxJson(schedule(), budget(), offerte);
    const node = ifcxNode(JSON.parse(json), 'Offerte');
    expect(node.attributes['bsi::ifc::class'].code).toBe('IfcApproval');
    expect(node.attributes['ifcx::contract::conditions']).toEqual({ text: 'Zie bijlage' });
    expect((await parseIfcx(bytes(json))).entityCount).toBe(budget().length + 3);
  });

  it('export → import houdt boom, volgorde en bedragen', () => {
    const items = budget();
    const res = importIfcx(generateIfcxJson(schedule(), items));
    expect(res.items.map((i) => [i.code, i.description, i.depth, i.total])).toEqual(items.map((i) => [i.code, i.description, i.depth, i.total]));
    const byDesc = (d: string) => res.items.find((i) => i.description === d)!;
    expect(byDesc('Graafmachine').parentId).toBe(byDesc('Ontgraven').id);
    expect(byDesc('Afvoeren').parentId).toBe(byDesc('Grondwerk').id);
    expect(res.schedule.name).toBe('IFC5 test');
    expect(res.schedule.projectName).toBe('Villa / Den Haag');
  });

  it('een oud Calc-bestand (geneste knopen, inherits als lijst) importeert nog steeds', () => {
    const legacy = {
      header: { id: 'x', version: 'ifcx_alpha', author: 'Open Calc Studio', timestamp: '', description: '' },
      imports: [], schemas: {},
      data: [{
        path: '/Project/Oud', inherits: ['IfcProject'], attributes: { 'bsi::ifc::prop::Name': 'Oud project' },
        children: {
          CostSchedules: {
            path: '/Project/Oud/CostSchedules/B', inherits: ['IfcCostSchedule'], attributes: { 'bsi::ifc::prop::Name': 'Oude begroting' },
            children: {
              '01': {
                path: '/Project/Oud/CostSchedules/B/CostItems/01', inherits: ['IfcCostItem'],
                attributes: { 'bsi::ifc::prop::Name': '01', 'bsi::ifc::prop::Description': 'Grondwerk', 'ifcx::ocs::rowType': 'chapter' },
                children: {
                  '01.01': {
                    path: '/Project/Oud/CostSchedules/B/CostItems/01/01.01', inherits: ['IfcCostItem'],
                    attributes: { 'bsi::ifc::prop::Name': '01.01', 'bsi::ifc::prop::Description': 'Ontgraven', 'ifcx::ocs::rowType': 'begrotingspost', 'ifcx::cost::total': 50 },
                  },
                },
              },
            },
          },
        },
      }],
    };
    const res = importIfcx(JSON.stringify(legacy));
    expect(res.schedule.name).toBe('Oude begroting');
    expect(res.items.map((i) => [i.code, i.depth, i.total])).toEqual([['01', 0, 0], ['01.01', 1, 50]]);
    expect(res.items[1].parentId).toBe(res.items[0].id);
    const folder = analyzeIfcxFolder([{ name: 'oud.ifcx', content: JSON.stringify(legacy) }]);
    expect(folder.files[0].objectCount).toBe(4);
  });

  it('structuurweergave en mapoverzicht tonen de platte export als boom', () => {
    const items = budget();
    const json = generateIfcxJson(schedule(), items);
    const structure = extractStructure('begroting.ifcx', json);
    expect(structure.objectCount).toBe(items.length + 2);
    expect(structure.roots).toHaveLength(1);
    const [project] = structure.roots;
    expect(project.type).toBe('IfcProject');
    const [sched] = project.children;
    expect(sched.type).toBe('IfcCostSchedule');
    expect(sched.children.map((c) => c.name)).toEqual(['01 — Grondwerk', '02 — Funderingen']);
    expect(sched.children[0].children[0].children[0].name).toBe('Graafmachine');

    const folder = analyzeIfcxFolder([{ name: 'begroting.ifcx', content: json }]);
    expect(folder.files[0].objectCount).toBe(items.length + 2);
    expect(folder.files[0].objectTypes[0]).toEqual({ type: 'IfcCostItem', count: items.length });
  });

  it('het OpenAEC-profiel heeft ook een IFC5-header', async () => {
    const json = generateOpenaecIfcx(schedule(), budget());
    expect(JSON.parse(json).header).toMatchObject({ ifcxVersion: 'ifcx_alpha', dataVersion: '1.0.0', version: 'ifcx_alpha' });
    await expect(parseIfcx(bytes(json))).resolves.toBeDefined();
  });
});

describe('composeIfcx (IFC5-lagen)', () => {
  it('voegt knopen met hetzelfde pad samen, erft via inherits en volgt kindpaden', () => {
    const roots = composeIfcx([
      { path: 'type', attributes: { 'x::material': 'beton', 'x::kleur': 'grijs' } },
      { path: 'root', children: { a: 'child' } },
      { path: 'child', inherits: { t: 'type' }, attributes: { 'x::kleur': 'rood' } },
      { path: 'child', attributes: { 'x::material': null, 'x::extra': 1 } },
    ]);
    expect(roots.map((r) => r.path)).toEqual(['type', 'root']);
    expect(roots[1].children!.a.attributes).toEqual({ 'x::kleur': 'rood', 'x::extra': 1 });
  });

  it('een kringverwijzing loopt niet vast', () => {
    const roots = composeIfcx([
      { path: 'top', children: { a: 'a' } },
      { path: 'a', children: { b: 'b' } },
      { path: 'b', children: { a: 'a' } },
    ]);
    expect(roots).toHaveLength(1);
    expect(roots[0].children!.a.children!.b.children).toBeUndefined();
  });
});
