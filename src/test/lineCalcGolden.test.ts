/**
 * Gouden vergelijking voor het rekenmodel van een regel (fase 1 + 3 van #173).
 * Rekent echte bestanden en randgevallen door en vergelijkt elk bedrag met een
 * vastgelegde momentopname. Zo is te bewijzen dat het samenvoegen van de
 * rekenregel geen cent verandert.
 *
 * Momentopname opnieuw vastleggen (alleen als een bedrag bewust verandert):
 *   LINE_GOLDEN=write npx vitest run src/test/lineCalcGolden.test.ts
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CostItem, CostSchedule } from '@/types/costModel';
import {
  computeKostprijsBreakdown,
  effectiveTarieven,
  getGrandTotal,
  getStaartBreakdown,
  recalculateItems,
} from '@/services/calculation/calculator';
import { regelHours } from '@/services/calculation/labourHours';
import { importBc3File } from '@/services/importers/bc3Importer';
import { importCuf } from '@/services/importers/cufImporter';
import { importRsx } from '@/services/importers/rsxImporter';
import { importNsx } from '@/services/importers/nsxImporter';
import { importZsx } from '@/services/importers/zsxImporter';
import { importTradxml } from '@/services/importers/tradxmlImporter';
import { makeCostItem } from '@/services/importers/core';

const ROOT = path.resolve(__dirname, '../..');
const SNAPSHOT = path.join(ROOT, 'src/test/fixtures/lineCalcGolden.json');

interface Dataset { items: CostItem[]; schedule?: Partial<CostSchedule> | null }

const r = (v: number | null | undefined) => (v == null ? null : Math.round(v * 1e6) / 1e6);
const readBuf = (p: string) => { const b = fs.readFileSync(path.join(ROOT, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const readText = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function edgeCases(): Dataset {
  const items: CostItem[] = [
    makeCostItem({ id: 'h', rowType: 'chapter', parentId: null, description: 'H' }),
    makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', description: 'P', quantity: 1 }),
  ];
  const line = (id: string, f: Partial<CostItem>) => items.push(makeCostItem({ id, rowType: 'regel', parentId: 'p', description: id, ...f }));
  line('glue', { quantity: 5, normQuantity: 2, normUnitPrice: 10, resourceType: 'materiaal' });
  line('glueA', { quantity: 5, normQuantity: 2, normUnitPrice: 10, resourceType: 'materiaal', tariefGroep: 'A' });
  line('rate0', { quantity: 5, normQuantity: 2, normUnitPrice: 10, resourceType: 'materiaal', tariefGroep: 'C' });
  line('norm0', { quantity: 4, normQuantity: 0, normUnitPrice: 25, resourceType: 'onderaannemer' });
  line('normNull', { quantity: 4, normQuantity: null, normUnitPrice: 25, resourceType: 'materiaal' });
  line('fixedLabour', { quantity: 3, normQuantity: null, laborPrice: 40, normUnitPrice: 5, resourceType: 'arbeid' });
  line('ownWageGroup', { quantity: 14, unit: 'uur', normQuantity: null, laborPrice: 60, tariefGroep: 'B', resourceType: 'arbeid' });
  line('cap2', { quantity: 10, normQuantity: 1.5, normFactor: 2, normUnitPrice: 3, tariefGroep: 'A', resourceType: 'arbeid' });
  line('cap2mat', { quantity: 10, normQuantity: 1.5, normFactor: 2, normUnitPrice: 3, resourceType: 'materiaal' });
  line('negative', { quantity: -2, normQuantity: 0.5, normUnitPrice: 8, tariefGroep: 'B', resourceType: 'arbeid' });
  line('hourLine', { quantity: 82, unit: 'uur', normQuantity: 1, tariefGroep: 'A', resourceType: 'arbeid' });
  line('subcontractGroup', { quantity: 2, normQuantity: 3, normUnitPrice: 100, tariefGroep: 'A', resourceType: 'onderaannemer' });
  items.push(makeCostItem({ id: 'bare', rowType: 'begrotingspost', parentId: 'h', description: 'bare', quantity: 3, normUnitPrice: 7, materialPrice: 2, laborPrice: 11 }));
  return { items, schedule: { tarieven: { A: 64, B: 43, C: 0 } } };
}

function datasets(): Record<string, Dataset> {
  const out: Record<string, Dataset> = {};
  for (const f of ['test/fixtures/legacy/voorbeeld.ifcCalc', 'test/fixtures/legacy/sample-en.ifcCalc', 'test/fixtures/legacy/sample-pt.ifcCalc',
    'test/fixtures/import-formats/01-ifccalc-klein.ifcCalc', 'test/fixtures/import-formats/02-ifccalc-staart.ifcCalc',
    'test/fixtures/import-formats/03-ifccalc-kengetallen.ifcCalc']) {
    const j = JSON.parse(readText(f));
    out[f] = { items: j.items, schedule: j.schedule };
  }
  for (const f of fs.readdirSync(path.join(ROOT, 'verification/bc3')).filter((n) => n.endsWith('.bc3')).sort()) {
    const p = `verification/bc3/${f}`;
    try { out[p] = importBc3File(readBuf(p)); } catch { /* niet leesbaar: overslaan */ }
  }
  out.cuf = importCuf(readText('src/test/fixtures/imports/sample.cuf.xml'));
  out.rsx = importRsx(readText('src/test/fixtures/imports/sample.rsx'));
  out.nsx = importNsx(readText('src/test/fixtures/imports/sample.nsx')) as unknown as Dataset;
  out.zsx = importZsx(readText('src/test/fixtures/imports/sample.zsx')) as unknown as Dataset;
  out.tradxml = importTradxml(readText('src/test/fixtures/imports/sample.tradxml'));
  for (const f of ['test/fixtures/import-formats/08-rsx-raw.rsx', 'test/fixtures/import-formats/09-rsx-raw-klein.rsx']) out[f] = importRsx(readText(f));
  out.edge = edgeCases();
  return out;
}

function fingerprint(ds: Dataset) {
  const s = ds.schedule ?? {};
  const items = recalculateItems(structuredClone(ds.items), effectiveTarieven(s), s.priceRounding, s.measurementDecimals);
  return {
    items: items.map((i) => [i.rowType, r(i.total), r(i.unitPrice), r(i.laborPrice), r(i.materialPrice), i.rowType === 'regel' ? r(regelHours(i)) : null]),
    kostprijs: JSON.parse(JSON.stringify(computeKostprijsBreakdown(items), (_k, v) => (typeof v === 'number' ? r(v) : v))),
    staart: JSON.parse(JSON.stringify(getStaartBreakdown(items), (_k, v) => (typeof v === 'number' ? r(v) : v))),
    grand: r(getGrandTotal(items)),
  };
}

/** Klein genoeg om in te checken: per bestand een vingerafdruk plus het totaal. */
function summary(fp: ReturnType<typeof fingerprint>) {
  return { lines: fp.items.length, grand: fp.grand, hash: crypto.createHash('sha256').update(JSON.stringify(fp)).digest('hex') };
}

describe('rekenregel van een regel: geen cent verschil', () => {
  it('alle bestanden en randgevallen rekenen hetzelfde als de momentopname', () => {
    const now: Record<string, ReturnType<typeof summary>> = {};
    for (const [name, ds] of Object.entries(datasets())) if (Array.isArray(ds.items)) now[name] = summary(fingerprint(ds));
    if (process.env.LINE_GOLDEN === 'write') {
      fs.writeFileSync(SNAPSHOT, JSON.stringify(now, null, 2) + String.fromCharCode(10));
      return;
    }
    const before = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
    expect(now).toEqual(before);
  }, 180_000); // ruim: een BC3-database van 63.000 regels zit erbij
});
