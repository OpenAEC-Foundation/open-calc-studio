import { act } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { confirmBc3Import } from '@/components/common/Bc3ReviewDialog';
import { importBc3 } from '@/services/importers/bc3Importer';

/** One chapter (file says 20) with one item: 2 × 12 = 24, so the chapter and the total differ by 4. */
const sample = [
  '~V||FIEBDC-3/2020|Test||ANSI|||||',
  '~C|PROJECT##||Test project|20||0|',
  '~C|CAP#||Test chapter|20||0|',
  '~C|P1|m|Test item|12||0|',
  '~D|PROJECT##|CAP#\\1\\1\\|',
  '~D|CAP#|P1\\1\\2\\|',
].join('\n');

const dialog = () => document.querySelector<HTMLElement>('.bc3-review-dialog');
const button = (text: string) => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === text)!;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
});

describe('BC3 review before import (#161)', () => {
  it('keeps the amounts of the file per chapter and item', () => {
    const result = importBc3(sample);
    const chapter = result.items.find((i) => i.rowType === 'chapter')!;
    const post = result.items.find((i) => i.rowType === 'begrotingspost')!;
    expect(result.bc3Review).toEqual({
      sourceTotal: 20,
      sourceAmounts: { [chapter.id]: 20, [post.id]: 24 },
      indirectPercent: 0,
      embeddedIndirect: false,
    });
  });

  it.each([true, false])('shows counts, file and calculated totals, and resolves with the answer (import = %s)', async (accept) => {
    const result = importBc3(sample);
    let decision!: Promise<boolean>;
    await act(async () => { decision = confirmBc3Import(result, 'test.bc3'); });
    expect(dialog()).not.toBeNull();
    const summary = dialog()!.querySelector('.bc3-review-summary')!;
    expect(summary).toHaveTextContent(/Chapters\s*1/);
    expect(summary).toHaveTextContent(/Items\s*1/);
    expect(dialog()!.querySelector('.bc3-review-totals')).toHaveTextContent(/20[.,]00.*24[.,]00.*\+\D*4[.,]00/);
    // Only the chapter differs (file 20, calculated 24); the item matches (2 x 12 = 24) and shows after unticking the filter.
    const table = () => dialog()!.querySelector('.bc3-review-table tbody')!;
    expect(table()).toHaveTextContent('Test chapter');
    expect(table()).not.toHaveTextContent('Test item');
    await act(async () => { dialog()!.querySelector<HTMLInputElement>('.bc3-review-filter input')!.click(); });
    expect(table()).toHaveTextContent('Test item');
    await act(async () => { button(accept ? 'Import' : 'Cancel').click(); });
    await expect(decision).resolves.toBe(accept);
    await act(async () => { await Promise.resolve(); });
    expect(dialog()).toBeNull();
  });

  it('asks nothing for other formats', async () => {
    await expect(confirmBc3Import({ schedule: {}, items: [], warnings: [] }, 'x.csv')).resolves.toBe(true);
    expect(dialog()).toBeNull();
  });
});
