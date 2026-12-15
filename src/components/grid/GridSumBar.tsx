import { useTranslation } from 'react-i18next';
import type { CostItem } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { regelSum } from '@/services/grid/regelSum';

/**
 * De som van de gekozen regel onder het grid (#173 stap 1), in elke weergave, zodat je
 * elke regel kunt narekenen zonder met de muis over cellen te gaan. Altijd
 * even hoog, ook zonder som, zodat het grid niet verspringt. Uit te zetten
 * onder Voorkeuren > Weergave (standaard uit).
 */
export function GridSumBar({ item }: { item: CostItem | undefined }) {
  const { t } = useTranslation();
  const schedule = useAppStore((s) => s.schedule);
  const parts = item && !item.id.startsWith('footer:')
    ? regelSum(item, effectiveTarieven(schedule), schedule.currency, t)
    : [];
  const name = item?.description?.trim() ?? '';
  // Hele som als tooltip: bij een smal venster valt het eind weg.
  const full = parts.map((p) => p.text).join(' ');
  return (
    <div className="grid-sum-bar" data-testid="grid-sum-bar" title={full || undefined}>
      <span className="grid-sum-label">{t('grid:sumBar.label')}</span>
      {parts.length === 0
        ? <span className="grid-sum-empty">{t('grid:sumBar.empty')}</span>
        : <>
          {name && <span className="grid-sum-name">{name}</span>}
          <span className="grid-sum-text">
            {parts.map((part, i) => (
              <span key={i} className={part.strong ? 'is-result' : part.aside ? 'is-aside' : part.muted ? 'is-note' : undefined}>
                {part.aside ? `(${part.text})` : part.text}
              </span>
            ))}
          </span>
        </>}
    </div>
  );
}
