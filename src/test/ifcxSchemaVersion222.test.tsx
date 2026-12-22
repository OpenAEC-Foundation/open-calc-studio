import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fullProject } from './helpers/fullProject';
import { projectToIfcx, serializeIfcx } from '@/services/ifcx/writeProject';
import { IFCX_SCHEMA_VERSION } from '@/services/ifcx/schemaVersion';
import { ifcxSchemaConflict, ifcxSchemaOf, isNewerSchema } from '@/services/ifcx/schemaOf';

const disk = vi.hoisted(() => new Map<string, string>());
// Een .ifcx wordt als bytes gelezen: dan blijft een bytevolgordeteken bekend.
const readFile = vi.hoisted(() => vi.fn(async (path: string) => {
  const text = disk.get(path);
  if (text === undefined) throw Error(`missing ${path}`);
  return new TextEncoder().encode(text);
}));
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile, readTextFile: async (path: string) => new TextDecoder().decode(await readFile(path)) }));
vi.mock('@/services/file/nativeFileService', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/services/file/nativeFileService')>(),
  isTauriEnvironment: () => true,
  showError: vi.fn(async () => {}),
}));

const { useAppStore } = await import('@/state/appStore');
const { useFileOperations } = await import('@/hooks/useFileOperations');
const { useRecentSchemas } = await import('@/hooks/useRecentSchemas');
const { showError } = await import('@/services/file/nativeFileService');

const NEWER = '2099.01.0';
const own = serializeIfcx(fullProject());
const newer = own.split(IFCX_SCHEMA_VERSION).join(NEWER);

describe('schemaversie van een IFCX-bestand (#222)', () => {
  it('leest de versie uit imports, en anders uit de kop', () => {
    expect(ifcxSchemaOf(own)).toBe(IFCX_SCHEMA_VERSION);
    const doc = projectToIfcx(fullProject());
    doc.header.openaecSchema = '2026.52.0';
    expect(ifcxSchemaOf(JSON.stringify(doc))).toBe(IFCX_SCHEMA_VERSION);
    expect(ifcxSchemaOf(JSON.stringify({ ...doc, imports: [] }))).toBe('2026.52.0');
    expect(ifcxSchemaOf('{"schedule":{},"items":[]}')).toBeNull();
  });

  it('waarschuwt alleen als kop en imports verschillen', () => {
    expect(ifcxSchemaConflict(own)).toBeNull();
    const doc = projectToIfcx(fullProject());
    delete doc.header.openaecSchema;
    expect(ifcxSchemaConflict(JSON.stringify(doc))).toBeNull();
    doc.header.openaecSchema = '2026.52.0';
    expect(ifcxSchemaConflict(JSON.stringify(doc))).toContain('2026.52.0');
    expect(ifcxSchemaConflict(JSON.stringify({ ...doc, imports: [] }))).toBeNull();
  });

  it('laat zich niet misleiden door een omschrijving', () => {
    expect(ifcxSchemaOf(JSON.stringify({ description: '"openaecSchema": "2099.01.0"' }))).toBeNull();
    expect(ifcxSchemaOf(JSON.stringify({ description: 'https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2099.01.0/openaec.ifcx' }))).toBeNull();
  });

  it('vergelijkt per deel als getal', () => {
    expect(isNewerSchema('2027.3.0', '2026.52.0')).toBe(true);
    expect(isNewerSchema('2026.9.0', '2026.52.0')).toBe(false);
    expect(isNewerSchema('2026.52.1', '2026.52.0')).toBe(true);
    expect(isNewerSchema('2026.52', '2026.52.0')).toBe(false);
  });
});

describe('openen en recente bestanden (#222)', () => {
  const initial = useAppStore.getState();
  let node: HTMLDivElement, root: Root;
  let ops: ReturnType<typeof useFileOperations>;
  let versions: Record<string, string>;
  let paths: string[] = [];
  let visible = false;
  function Harness() { ops = useFileOperations(); versions = useRecentSchemas(paths, visible); return null; }
  /** React tekent pas aan het eind van `act`, dus wachten gaat in losse stapjes. */
  const until = async (ready: () => boolean) => {
    for (let i = 0; i < 400 && !ready(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(ready()).toBe(true);
  };
  const render = () => act(async () => { root.render(<Harness />); });
  const dialog = () => document.querySelector('.newer-schema-dialog');
  const click = (index: number) => act(async () => {
    (dialog()!.querySelectorAll('.newer-schema-footer button')[index] as HTMLButtonElement).click();
  });
  /** Openen via de recente bestanden; `finished` is waar als het klaar is. */
  const open = async (path: string) => {
    const state = { finished: false };
    await act(async () => { void ops.openRecentFile(path).then(() => { state.finished = true; }); });
    return state;
  };

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    useAppStore.setState(initial, true);
    disk.clear(); readFile.mockClear(); vi.mocked(showError).mockClear();
    paths = []; visible = false;
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await render();
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it('opent een bestand met dezelfde schemaversie zonder vraag', async () => {
    disk.set('C:/p/a.ifcx', own);
    const before = useAppStore.getState().documents.length;
    const opening = await open('C:/p/a.ifcx');
    await until(() => opening.finished || !!dialog());
    expect(dialog()).toBeNull();
    expect(useAppStore.getState().documents).toHaveLength(before + 1);
  });

  it('vraagt het bij een nieuwere versie; Annuleren opent niets en geeft geen fout', async () => {
    disk.set('C:/p/nieuw.ifcx', newer);
    const before = useAppStore.getState().documents.length;
    const opening = await open('C:/p/nieuw.ifcx');
    await until(() => !!dialog());
    expect(dialog()!.textContent).toContain('nieuw.ifcx');
    expect(dialog()!.textContent).toContain(NEWER);
    expect(dialog()!.textContent).toContain(IFCX_SCHEMA_VERSION);
    await click(0);
    await until(() => opening.finished);
    expect(useAppStore.getState().documents).toHaveLength(before);
    expect(showError).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('waarschuwt als kop en imports een andere versie noemen, en opent daarna gewoon', async () => {
    const doc = JSON.parse(own);
    doc.header.openaecSchema = '2026.51.0';
    disk.set('C:/p/twee.ifcx', JSON.stringify(doc));
    const before = useAppStore.getState().documents.length;
    const opening = await open('C:/p/twee.ifcx');
    await until(() => !!dialog());
    expect(dialog()!.textContent).toContain('2026.51.0');
    await click(1);
    await until(() => opening.finished);
    expect(useAppStore.getState().documents).toHaveLength(before + 1);
  });

  it('Openen in dat venster opent het bestand', async () => {
    disk.set('C:/p/nieuw.ifcx', newer);
    const before = useAppStore.getState().documents.length;
    const opening = await open('C:/p/nieuw.ifcx');
    await until(() => !!dialog());
    await click(1);
    await until(() => opening.finished);
    expect(useAppStore.getState().documents).toHaveLength(before + 1);
  });

  it('toont bij recente bestanden alleen de versie van leesbare IFCX-bestanden, en leest pas als de lijst in beeld is', async () => {
    disk.set('C:/p/a.ifcx', own); disk.set('C:/p/b.ifcCalc', '{}');
    paths = ['C:/p/weg.ifcx', 'C:/p/a.ifcx', 'C:/p/b.ifcCalc', 'ocs-host:c.ifcx'];
    await render();
    expect(readFile).not.toHaveBeenCalled();
    visible = true;
    await render();
    await until(() => Object.keys(versions).length > 0);
    expect(versions).toEqual({ 'C:/p/a.ifcx': IFCX_SCHEMA_VERSION });
    expect(readFile.mock.calls.map(([p]) => p).sort()).toEqual(['C:/p/a.ifcx', 'C:/p/weg.ifcx']);
  });
});
