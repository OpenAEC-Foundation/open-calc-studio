import { pickTable } from './pickTable';

/** File of the client → columns → preview → the same file with prices (#356). Excel files are heavy to read and write, so that part loads when it is needed. */
export function fillPricesIntoFile(): Promise<void> {
  return pickTable(['xlsx', 'xlsm'], async (picked) => (await import('./FillPricesDialog')).showFillPrices(picked));
}
