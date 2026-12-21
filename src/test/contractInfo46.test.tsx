import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectInfoSettings } from '@/components/report/ProjectInfoSettings';
import { useAppStore } from '@/state/appStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import i18next from '@/i18n/config';
import { effectiveContractSum, hasContractInfo, readContractInfo } from '@/services/contract/contractInfo';
import { serializeProject, deserializeProject } from '@/services/file/fileService';

describe('contract data (issue #46)', () => {
  it('reads missing or broken data as an empty contract', () => {
    expect(readContractInfo(undefined)).toEqual({ contractor: '', contractNumber: '', contractSum: null, retentionPercent: 0, advancePayment: 0 });
    expect(readContractInfo('x')).toEqual(readContractInfo(undefined));
    expect(hasContractInfo(undefined)).toBe(false);
  });

  it('keeps values within bounds', () => {
    const c = readContractInfo({ contractor: 'Bouw BV', contractSum: -5, retentionPercent: 150, advancePayment: -1, contractDate: '1-12-2026' });
    expect(c).toEqual({ contractor: 'Bouw BV', contractNumber: '', contractSum: null, retentionPercent: 100, advancePayment: 0 });
    expect(readContractInfo({ retentionPercent: Number.NaN }).retentionPercent).toBe(0);
    expect(readContractInfo({ contractDate: '2026-12-01' }).contractDate).toBe('2026-12-01');
    expect(hasContractInfo({ retentionPercent: 5 })).toBe(true);
  });

  it('uses the agreed contract sum, or else the estimate total', () => {
    expect(effectiveContractSum({ contractSum: 95000 }, 100000)).toBe(95000);
    expect(effectiveContractSum({ contractSum: null }, 100000)).toBe(100000);
    expect(effectiveContractSum(undefined, 100000)).toBe(100000);
    expect(effectiveContractSum({ contractSum: 0 }, 100000)).toBe(100000);
  });
});

describe('contract block in the project data dialog', () => {
  const initial = useAppStore.getState();
  let node: HTMLDivElement, root: Root;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    useAppStore.getState().addDocument({ id: 'c46', items: [] });
    useAppStore.getState().updateDocument('c46', { isModified: false });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<ProjectInfoSettings />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  const input = (id: string) => node.querySelector<HTMLInputElement>(`#${id}`)!;
  async function type(id: string, value: string, key: 'Enter' | 'blur' = 'Enter') {
    const el = input(id);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      if (key === 'Enter') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      else el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
  }
  const contract = () => readContractInfo(useAppStore.getState().schedule.contract);
  const modified = () => useAppStore.getState().documents.find(d => d.id === 'c46')!.isModified;

  it('shows the block with Dutch labels', () => {
    expect(node.textContent).toContain('Contract');
    expect(node.textContent).toContain('Aannemer');
    expect(node.textContent).toContain('Inhouding per termijn (%)');
  });

  it('is collapsed while no contract is entered, and open once there is one', async () => {
    expect(node.querySelector<HTMLDetailsElement>('details.contract-settings')!.open).toBe(false);
    useAppStore.getState().setSchedule({ contract: readContractInfo({ contractor: 'Bouw BV' }) });
    await act(async () => root.unmount());
    root = createRoot(node);
    await act(async () => root.render(<ProjectInfoSettings />));
    const details = node.querySelector<HTMLDetailsElement>('details.contract-settings')!;
    expect(details.open).toBe(true);
  });

  it('every block is a collapsible section; only the project starts open while the rest is empty', () => {
    const cards = [...node.querySelectorAll<HTMLDetailsElement>('details.pd-card')];
    // Project, cost groups, contract, your company (#197 follow-up), measurement sheet (#139).
    expect(cards.map(c => c.open)).toEqual([true, false, false, false, false]);
    expect(node.querySelectorAll('.pd-total').length).toBe(2);
  });

  it('the project card is open every time, even after someone closed it; the other cards remember', async () => {
    // What an earlier session left behind: project closed, contract opened.
    window.localStorage.setItem('ocs.projectData.open.project', '0');
    window.localStorage.setItem('ocs.projectData.open.contract', '1');
    try {
      await act(async () => root.unmount());
      root = createRoot(node);
      await act(async () => root.render(<ProjectInfoSettings />));
      const cards = [...node.querySelectorAll<HTMLDetailsElement>('details.pd-card')];
      expect(cards[0].open).toBe(true);
      expect(node.querySelector('#pd-project-name')).not.toBeNull();
      expect(node.querySelector<HTMLDetailsElement>('details.contract-settings')!.open).toBe(true);
    } finally {
      window.localStorage.removeItem('ocs.projectData.open.project');
      window.localStorage.removeItem('ocs.projectData.open.contract');
    }
  });

  it('stores what the user enters and marks the document modified', async () => {
    await type('contract-contractor', 'Bouwbedrijf De Vries');
    await type('contract-sum', '1.250.000,50');
    await type('contract-retention', '5');
    await type('contract-advance', '100.000');
    expect(contract()).toMatchObject({ contractor: 'Bouwbedrijf De Vries', contractSum: 1250000.5, retentionPercent: 5, advancePayment: 100000 });
    expect(modified()).toBe(true);
  });

  it('clamps retention to 100 % and keeps the old value on unreadable input', async () => {
    await type('contract-retention', '150');
    expect(contract().retentionPercent).toBe(100);
    expect(input('contract-retention').value).toBe('100');
    await type('contract-sum', '5000');
    await type('contract-sum', '12 euro');
    expect(contract().contractSum).toBe(5000);
    expect(input('contract-sum').value).toBe('5000');
  });

  it('clearing the contract sum follows the estimate again', async () => {
    await type('contract-sum', '5000');
    await type('contract-sum', '');
    expect(contract().contractSum).toBeNull();
  });

  it('leaving a field without a change does not mark the document modified', async () => {
    await type('contract-retention', '', 'blur');
    await type('contract-sum', '', 'blur');
    expect(modified()).toBe(false);
    expect(useAppStore.getState().schedule.contract).toBeUndefined();
    // Also a field that holds a value: leaving it untouched changes nothing.
    await type('contract-retention', '5');
    useAppStore.getState().updateDocument('c46', { isModified: false });
    await type('contract-retention', '5', 'blur');
    expect(modified()).toBe(false);
  });

  it('keyboard: Tab moves on from a section header and skips collapsed sections', async () => {
    await act(async () => root.unmount());
    root = createRoot(node);
    const dialogRef = { current: null as HTMLDivElement | null };
    const Host = () => {
      useDialogFocus(dialogRef, true, () => {});
      return <div ref={dialogRef} tabIndex={-1}><button id="first">x</button><ProjectInfoSettings /></div>;
    };
    await act(async () => root.render(<Host />));
    const summaries = [...node.querySelectorAll<HTMLElement>('summary')];
    const tab = (shiftKey = false) => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // On a header in the middle: the browser moves focus itself (no jump back to the start).
    summaries[0].focus();
    expect(tab()).toBe(false);
    // Also on a collapsed header in the middle.
    summaries[2].focus();
    expect(tab()).toBe(false);
    // The last header belongs to a collapsed section: Tab wraps to the first control,
    // not to a field hidden inside that section.
    const last = summaries[summaries.length - 1];
    expect((last.parentElement as HTMLDetailsElement).open).toBe(false);
    last.focus();
    expect(tab()).toBe(true);
    expect(document.activeElement!.id).toBe('first');
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it('survives saving and opening the project file', async () => {
    await type('contract-contractor', 'Aannemer X');
    await type('contract-retention', '5');
    const s = useAppStore.getState();
    const json = serializeProject(s.schedule, s.items);
    const back = deserializeProject(json);
    expect(readContractInfo(back.schedule.contract)).toMatchObject({ contractor: 'Aannemer X', retentionPercent: 5 });
  });
});
