// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { RecoveryBar, RecoverySavedStatus } from '@/components/common/RecoveryBar';
import { listRecovery, recoveryWindowId } from '@/services/file/recovery';
import { useAppStore } from '@/state/appStore';
import appSource from '@/App.tsx?raw';

it('een geslaagde herstelopslag staat in de statusbalk en opent geen balk boven het werkblad', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const node = document.createElement('div'); document.body.append(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<><RecoveryBar /><footer><RecoverySavedStatus /></footer></>));
    await act(async () => { useAppStore.getState().addDocument({ id: 'a', fileName: 'A', isModified: true }); });
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      expect(node.querySelector('footer .status-recovery')).not.toBeNull();
    }, { timeout: 8000 });
    expect((await listRecovery()).map(r => r.id)).toContain(recoveryWindowId());
    expect(node.querySelector('.recovery-bar')).toBeNull();
  } finally { await act(async () => root.unmount()); node.remove(); }
}, 15000);

it('de herstelbalk en foutmelding staan onder de titelbalk, want het Bestand-menu en Help beginnen vast op 32px', () => {
  const shell = appSource.slice(appSource.indexOf('oa-app calc-studio-shell'));
  const title = shell.indexOf('<TitleBar');
  expect(title).toBeGreaterThan(0);
  expect(shell.indexOf('<RecoveryBar')).toBeGreaterThan(title);
  expect(shell.indexOf('{hostError &&')).toBeGreaterThan(title);
});
