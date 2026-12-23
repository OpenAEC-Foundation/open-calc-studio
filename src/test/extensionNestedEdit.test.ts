import { beforeEach, expect, it } from 'vitest';
import { createExtensionApi } from '@/extensions/extensionApi';
import { useAppStore } from '@/state/appStore';

// An extension may change the items from getItems() in place. The undo steps share
// their items with the store, so that must not reach them: not in nested data either.

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const count = (items: typeof initial.items) => items.find(item => item.id === post)!.measurementLines![0].count;
let post: string;

beforeEach(() => {
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'extension-doc', items: [] });
  post = s().addItem(s().addChapter(null));
  s().setMeasurementLines(post, [{ id: 'm', description: '', count: 2, length: 3, width: null, height: null }]);
});

it('keeps a measurement line that an extension changes out of the undo step', () => {
  const { data } = createExtensionApi('test', []);
  data.pushHistory('extension');
  data.getItems().find(item => item.id === post)!.measurementLines![0].count = 9;
  expect(count(s().items)).toBe(2);

  data.recalculate();
  expect(count(s().items)).toBe(9);
  expect(s().items.find(item => item.id === post)!.quantity).toBe(27);

  expect(count(s().undo()!)).toBe(2);
});
