import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CostSchedule, ProjectFile } from '@/types/costModel';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { calcSchemas } from '@/services/ifcx/calcSchema';
import { canSaveInPlace } from '@/services/ifcx/ifcxFile';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { projectToIfcx, serializeIfcx, type IfcxNode } from '@/services/ifcx/writeProject';
import { generateOpenaecIfcx } from '@/services/ifc/openaecIfcxGenerator';
import { toIfcGlobalId, uuidOfGlobalId } from '@/services/ifc/ifcHelpers';
import { modelObjectPath } from '@/services/ifc/sharedEstimate';
import { importIfcx } from '@/services/importers/ifcxImporter';
import { SHARED_SCHEMAS, validateIfcx } from './helpers/ifcxValidator';

const schemas = { ...SHARED_SCHEMAS, ...calcSchemas() };
/** GlobalId's met de UUID die erin zit; de paren zijn met Python (`uuid`) berekend, niet met Calc. */
const GUIDS = [
  ['3cHSOn1B5Vx8wg_ICwfkOC', 'e645c631-04b1-5fec-8eaa-f9233aa6e60c'],
  ['0000000000000000000002', '00000000-0000-0000-0000-000000000002'],
  ['3$$$$$$$$$$$$$$$$$$$$$', 'ffffffff-ffff-ffff-ffff-ffffffffffff'],
];
const WALLS = GUIDS.map(([, uuid]) => uuid);
const withKey = (data: IfcxNode[], key: string) => data.filter((node) => key in node.attributes);
const works = (data: IfcxNode[]) => withKey(data, 'openaec::work');
const sharedExport = (project: Pick<ProjectFile, 'schedule' | 'items'>): IfcxNode[] => JSON.parse(generateOpenaecIfcx(project.schedule, project.items)).data;

/** Als `examples/heiwerk.ifcx` in ifcx-schema: twee posten op hetzelfde werk, elk met een eigen deel, en een taak. */
const piling = () => {
  const cost = (label: string, quantity: string, total: number, reference: object[]) => ({
    'openaec::label': label, 'openaec::work::reference': reference,
    'openaec::cost::estimateItem': { assumption: '', currency: 'EUR', quantity, rate: 250, status: 'voorbeeld', total, unit: 'EUR/st' },
  });
  const quantity = (value: number) => ({ 'openaec::quantity': { formula: '', status: '', unit: 'st', value } });
  return { header: {}, imports: [], schemas: {}, data: [
    { path: 'project', children: { heien: '/werk/heien' }, attributes: { 'openaec::label': 'Heiwerk' } },
    { path: '/werk/heien', attributes: { 'openaec::label': 'Heien', 'openaec::work': { name: 'Heien van zes palen', elements: ['paal-1', 'paal-2', 'paal-3'] } } },
    { path: 'werk-los', attributes: { 'openaec::work': { name: 'Nog zonder post', elements: [] } } },
    { path: 'aantal-a', attributes: quantity(2) }, { path: 'aantal-b', attributes: quantity(1) },
    { path: 'post-a', attributes: cost('Heien A', 'aantal-a', 500, [{ work: '/werk/heien', elements: ['paal-1', 'paal-2'] }]) },
    { path: 'post-b', attributes: cost('Heien B', 'aantal-b', 250, [{ work: '/werk/heien', elements: ['paal-3'] }]) },
    { path: 'taak', attributes: { 'openaec::work::reference': [{ work: '/werk/heien' }] } },
  ] };
};
const imported = (): ProjectFile => {
  const { schedule, items } = importIfcx(JSON.stringify(piling()));
  return deserializeProject(serializeProject({ ...createDefaultSchedule(), ...schedule } as CostSchedule, items));
};

/** Een begroting met een post op twee wanden uit een ingelezen IFC-model. */
const withTakeoff = (): ProjectFile => {
  const project = deserializeProject(readFileSync('src/data/samples/voorbeeld.ifcCalc', 'utf8'));
  project.schedule.ifcTakeoff = {
    models: [{ id: 'model', fileName: 'woning.ifc', elements: GUIDS.map(([globalId], i) => ({ id: `model:${i}`, expressId: i, globalId, name: `Wand ${i}`, type: 'IfcWall', quantities: [] })) }],
    entries: [{ fragmentId: 'f', label: 'Wanden', modelId: 'model', elementIds: [0, 1], quantityKey: '__count__', count: 2 }],
  };
  linkedPost(project).quantityLink = { source: 'ifc', fragmentId: 'f', quantity: 'count' };
  return project;
};
const linkedPost = (project: ProjectFile) => project.items.find((item) => item.rowType === 'begrotingspost' && item.quantity && item.total)!;

describe('gedeeld werk uit een gelezen bestand (#232)', () => {
  it('blijft bij importeren, opslaan en beide exports precies zoals het was', () => {
    const source = piling().data as IfcxNode[];
    const project = imported();
    for (const data of [projectToIfcx(project).data, sharedExport(project), projectToIfcx(ifcxToProject(serializeIfcx(project))!).data]) {
      expect(works(data).map(({ path, attributes }) => ({ path, attributes }))).toEqual(works(source).map(({ path, attributes }) => ({ path, attributes })));
      expect(withKey(data, 'openaec::cost::estimateItem').map((node) => node.attributes['openaec::work::reference']))
        .toEqual(withKey(source, 'openaec::cost::estimateItem').map((node) => node.attributes['openaec::work::reference']));
      expect(validateIfcx(data, schemas)).toEqual([]);
    }
  });

  it('een bestand met gedeeld werk is op zijn plek op te slaan, een met een onbekend veld in de verwijzing niet', () => {
    const text = serializeIfcx(imported());
    expect(canSaveInPlace('a.ifcx', text)).toBe(true);
    const doc = JSON.parse(text);
    withKey(doc.data, 'openaec::work::reference')[0].attributes['openaec::work::reference'] = [{ work: '/werk/heien', nieuw: 1 }];
    expect(canSaveInPlace('a.ifcx', JSON.stringify(doc))).toBe(false);
  });

  it('een knoop die werk en post tegelijk is, wordt niet dubbel geteld', () => {
    const doc = piling();
    Object.assign(doc.data[5].attributes, { 'openaec::work': { name: 'Zelf', elements: ['paal-1'] } });
    const { schedule, items } = importIfcx(JSON.stringify(doc));
    const project = deserializeProject(serializeProject({ ...createDefaultSchedule(), ...schedule } as CostSchedule, items));
    for (const data of [projectToIfcx(project).data, sharedExport(project)]) {
      expect(withKey(data, 'openaec::cost::estimateItem')).toHaveLength(2);
      expect(new Set(data.map((node) => node.path)).size).toBe(data.length);
      expect(works(data)).toHaveLength(3);
    }
  });
});

describe('werk bij een post met een koppeling aan een model (#232)', () => {
  it('het pad van een modelobject is de UUID in zijn GlobalId, en anders model en nummer', () => {
    for (const [globalId, uuid] of GUIDS) {
      expect(uuidOfGlobalId(globalId)).toBe(uuid);
      expect(toIfcGlobalId(uuid)).toBe(globalId);
    }
    const { models: [model] } = withTakeoff().schedule.ifcTakeoff!;
    for (const globalId of ['', '4cHSOn1B5Vx8wg_ICwfkOC', '3cHSOn1B5Vx8wg_ICwfkO', '3cHSOn1B5Vx8wg-ICwfkOC']) {
      expect(modelObjectPath(model, { ...model.elements[0], globalId })).toBe('model-0');
    }
  });

  it('zonder koppeling schrijft Calc geen werk', () => {
    const project = deserializeProject(readFileSync('src/data/samples/voorbeeld.ifcCalc', 'utf8'));
    for (const data of [projectToIfcx(project).data, sharedExport(project)]) {
      expect([...works(data), ...withKey(data, 'openaec::work::reference')]).toEqual([]);
    }
  });

  it('schrijft het werk met precies de gekoppelde objecten, en die objecten zelf', () => {
    const project = withTakeoff();
    for (const data of [projectToIfcx(project).data, sharedExport(project)]) {
      const [work, ...others] = works(data);
      expect(others).toEqual([]);
      expect(work.attributes['openaec::work']).toMatchObject({ elements: WALLS.slice(0, 2) });
      const [post, ...more] = withKey(data, 'openaec::work::reference');
      expect(more).toEqual([]);
      expect(post.attributes).toMatchObject({ 'openaec::work::reference': [{ work: work.path }], 'openaec::cost::estimateItem': {} });
      expect(data.filter((node) => (node.attributes['bsi::ifc::class'] as { code?: string } | undefined)?.code === 'IfcWall').map((node) => node.path)).toEqual(WALLS.slice(0, 2));
      expect(validateIfcx(data, schemas)).toEqual([]);
    }
  });

  it('volgt de koppeling: na openen staat het niet vast', () => {
    const text = serializeIfcx(withTakeoff());
    expect(canSaveInPlace('a.ifcx', text)).toBe(true);
    const back = ifcxToProject(text)!;
    expect(serializeIfcx(back)).toBe(text);
    expect(linkedPost(back).workReferences).toBeUndefined();
    back.schedule.ifcTakeoff!.entries[0].elementIds = [2];
    expect(works(projectToIfcx(back).data).map((node) => node.attributes['openaec::work'])).toMatchObject([{ elements: [WALLS[2]] }]);
    linkedPost(back).quantityLink = null;
    expect(works(projectToIfcx(back).data)).toEqual([]);
  });

  it('blijft staan als een ander het heeft aangepast of ook gebruikt', () => {
    const renamed = JSON.parse(serializeIfcx(withTakeoff()));
    (works(renamed.data)[0].attributes['openaec::work'] as { name: string }).name = 'Andere naam';
    const project = ifcxToProject(JSON.stringify(renamed))!;
    linkedPost(project).quantityLink = null;
    expect(works(projectToIfcx(project).data)).toEqual(works(renamed.data));

    const shared = JSON.parse(serializeIfcx(withTakeoff()));
    const other = withKey(shared.data, 'openaec::cost::estimateItem').find((node) => !('openaec::work::reference' in node.attributes))!;
    other.attributes['openaec::work::reference'] = [{ work: works(shared.data)[0].path, elements: [WALLS[0]] }];
    expect(canSaveInPlace('a.ifcx', JSON.stringify(shared))).toBe(true);
    const both = projectToIfcx(ifcxToProject(JSON.stringify(shared))!).data;
    expect(works(both)).toEqual(works(shared.data));
    expect(withKey(both, 'openaec::work::reference')).toHaveLength(2);
  });

  it('ook voor de modelobjecten uit het gedeelde kostenprofiel', () => {
    const doc = piling();
    doc.data[5].attributes = { ...doc.data[5].attributes, 'openaec::work::reference': undefined, 'openaec::links': [{ relation: 'costs', target: '/elements/a' }] } as never;
    const { schedule, items } = importIfcx(JSON.stringify(doc));
    const data = sharedExport({ schedule: { ...createDefaultSchedule(), ...schedule } as CostSchedule, items });
    expect(works(data).map((node) => node.attributes['openaec::work'])).toContainEqual({ name: '1 Heien A', elements: ['/elements/a'] });
  });
});
