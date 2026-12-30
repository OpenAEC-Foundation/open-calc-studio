import { beforeEach, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { openProjectInStore } from '@/services/file/openProject';
import { fullProject } from './helpers/fullProject';

// The quotation screens are gone (#129). What an opened file holds of a quotation has to survive a save.
const s = useAppStore.getState;
const initial = s();
const save = () => serializeProject(s().schedule, s().items, s().companyInfo, s().subSheets, s().offerte, s().snapshots);

beforeEach(() => useAppStore.setState(initial, true));

it('keeps the quotation of an opened file, also after a visit to another estimate', () => {
  const { offerte } = fullProject();
  const id = openProjectInStore(deserializeProject(JSON.stringify(fullProject())), 'a.ifcCalc', null);
  s().addDocument({ fileName: 'new' });
  expect(s().offerte).toBeUndefined();
  s().setActiveDocument(id);
  expect(JSON.parse(save()).offerte).toEqual(offerte);
});

it('writes no quotation in a new estimate', () => {
  s().addDocument({ fileName: 'new' });
  expect(JSON.parse(save())).not.toHaveProperty('offerte');
});
