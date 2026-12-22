// What a WpCalc file cannot say about a markup (#219): which kind of row it is, its
// place in Hours & markups and its base. Our export writes that in the free text
// field `code` of the `staart` table ("ocs:3:staart_ukk:kostprijs"), so the
// caption can be the person's own. A file from WpCalc itself has no such code.
import { isStagartRowType, type CostItem, type RowType } from '@/types/costModel';

export interface StaartCode {
  rowType: RowType;
  /** Place among the tail rows; the file itself follows the WpCalc layout. */
  position: number;
  /** On the direct costs only, without the markups above. */
  flat: boolean;
}

export function writeStaartCode(item: CostItem, position: number): string {
  return `ocs:${position}:${item.rowType}${item.staartBasis === 'kostprijs' ? ':kostprijs' : ''}`;
}

export function readStaartCode(code: string | null | undefined): StaartCode | null {
  const match = /^ocs:(\d+):(staart_\w+?)(:kostprijs)?$/.exec((code ?? '').trim());
  if (!match || !isStagartRowType(match[2] as RowType)) return null;
  return { position: Number(match[1]), rowType: match[2] as RowType, flat: !!match[3] };
}
