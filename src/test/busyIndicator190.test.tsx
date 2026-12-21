import { describe, expect, it } from 'vitest';
import { withBusy, withReadingFile } from '@/components/common/BusyIndicator';

/** #190: reading a large file shows a notice, so the app does not look frozen. */

const notice = () => document.querySelector('.busy-indicator');

describe('BusyIndicator (#190)', () => {
  it('shows the notice before the work starts and removes it afterwards', async () => {
    let seenDuringWork: string | null | undefined;
    const result = await withReadingFile('BCEXTGREM.bc3', () => {
      seenDuringWork = notice()?.textContent;
      return 42;
    });
    expect(result).toBe(42);
    expect(seenDuringWork).toContain('BCEXTGREM.bc3');
    await new Promise((r) => setTimeout(r, 0));
    expect(notice()).toBeNull();
  });

  it('also disappears when the work fails', async () => {
    await expect(withBusy('Reading x.bc3…', () => { throw new Error('broken'); })).rejects.toThrow('broken');
    await new Promise((r) => setTimeout(r, 0));
    expect(notice()).toBeNull();
  });

  it('shows the innermost message while calls are nested', async () => {
    let inner: string | null | undefined;
    let outerAfter: string | null | undefined;
    await withBusy('outer', async () => {
      await withBusy('inner', () => { inner = notice()?.textContent; });
      await new Promise((r) => setTimeout(r, 0));
      outerAfter = notice()?.textContent;
    });
    expect(inner).toBe('inner');
    expect(outerAfter).toBe('outer');
  });
});
