import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { RecoveryBar } from '@/components/common/RecoveryBar';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import { holdRecoveryLock, listAbandonedRecovery, listRecovery, recoveryWindowId, removeRecovery, writeRecovery, type RecoveryRecord } from '@/services/file/recovery';

/** Web Locks zoals vensters van dezelfde origin ze delen: een naam is bezet zolang de houder leeft. */
function fakeLocks() {
  const held = new Set<string>();
  return {
    held,
    request(name: string, callback: () => Promise<unknown>) {
      held.add(name);
      return callback().finally(() => held.delete(name));
    },
    async query() { return { held: [...held].map(name => ({ name })), pending: [] }; },
  };
}

const record = (id: string, fileName: string): RecoveryRecord => ({
  version: 1, id, savedAt: new Date().toISOString(), activeIndex: 0,
  documents: [{ fileName, originalPath: null, json: '{}' }],
});

// Elk venster heeft een eigen id; de tests gebruiken daarom per test een ander "open" venster.
const initial = useAppStore.getState();
let locks: ReturnType<typeof fakeLocks>;
beforeEach(async () => {
  useAppStore.setState(initial, true);
  for (const r of await listRecovery()) await removeRecovery(r.id);
  locks = fakeLocks();
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
});
afterEach(() => { delete (navigator as { locks?: unknown }).locks; });

describe('knownbug 119: het journaal van een venster dat nog open is, is niet "herstelbaar"', () => {
  it('laat het journaal van een levend venster weg en dat van een gesloten venster staan', async () => {
    await writeRecovery(record('venster-open-1', 'Open.ifcCalc'));
    await writeRecovery(record('venster-dicht', 'Dicht.ifcCalc'));
    await writeRecovery(record('dit-venster', 'Eigen.ifcCalc'));
    holdRecoveryLock('venster-open-1'); // het andere venster leeft nog
    expect((await listAbandonedRecovery('dit-venster')).map(r => r.id)).toEqual(['venster-dicht']);
  });

  it('biedt het journaal weer aan zodra het venster weg is', async () => {
    await writeRecovery(record('venster-open-2', 'Open.ifcCalc'));
    holdRecoveryLock('venster-open-2');
    expect(await listAbandonedRecovery('dit-venster')).toEqual([]);
    locks.held.clear(); // venster gesloten of gecrasht: de browser geeft het slot vrij
    expect((await listAbandonedRecovery('dit-venster')).map(r => r.id)).toEqual(['venster-open-2']);
  });

  it('toont zonder Web Locks alle journalen van andere vensters, zoals voorheen', async () => {
    delete (navigator as { locks?: unknown }).locks;
    await writeRecovery(record('venster-a', 'A.ifcCalc'));
    await writeRecovery(record('dit-venster', 'Eigen.ifcCalc'));
    expect((await listAbandonedRecovery('dit-venster')).map(r => r.id)).toEqual(['venster-a']);
  });

  it('de opdrachten recovery.* zien en raken alleen verlaten journalen', async () => {
    const own = recoveryWindowId();
    await writeRecovery(record('venster-open-5', 'Open.ifcCalc'));
    await writeRecovery(record('venster-dicht', 'Dicht.ifcCalc'));
    await writeRecovery(record(own, 'Eigen.ifcCalc'));
    holdRecoveryLock('venster-open-5');
    expect((await executeDesktopCommand('recovery.list') as { id: string }[]).map(r => r.id)).toEqual(['venster-dicht']);
    for (const id of [own, 'venster-open-5']) for (const action of ['recovery.restore', 'recovery.discard']) {
      await expect(executeDesktopCommand(action, { id })).rejects.toThrow('Unknown recovery id.');
    }
    expect(useAppStore.getState().documents).toHaveLength(0);
    expect(await executeDesktopCommand('recovery.discard', { id: 'venster-dicht' })).toEqual({ discarded: true });
    expect((await listRecovery()).map(r => r.id).sort()).toEqual([own, 'venster-open-5'].sort());
  });

  it('de herstelbalk houdt zelf een levenssignaal vast en toont alleen verlaten journalen', async () => {
    await writeRecovery(record('venster-open-4', 'Open.ifcCalc'));
    await writeRecovery(record('venster-dicht', 'Dicht.ifcCalc'));
    holdRecoveryLock('venster-open-4');
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const node = document.createElement('div'); document.body.append(node);
    const root: Root = createRoot(node);
    try {
      await act(async () => root.render(<RecoveryBar />));
      await vi.waitFor(() => expect(node.textContent).toContain('Dicht.ifcCalc'));
      expect(node.textContent).not.toContain('Open.ifcCalc');
      // Een ander venster ziet dit venster nu als levend.
      expect([...locks.held].some(name => name.endsWith(recoveryWindowId()))).toBe(true);
    } finally { await act(async () => root.unmount()); node.remove(); }
  });
});
