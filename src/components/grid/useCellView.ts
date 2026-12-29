import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';

/**
 * Wat elke cel nodig heeft naast zijn eigen rij: taal, weergave, valuta en
 * uurlonen. Eén keer opgehaald voor het hele grid in plaats van door elke cel.
 * Verandert er iets, dan is dit een nieuw object en tekenen alle rijen opnieuw.
 * Ook bij een andere getalnotatie of een ander land: dan komt er een nieuwe `t`.
 */
export function useCellView() {
  const { t } = useTranslation('grid');
  const gridView = useAppStore((s) => s.gridView);
  // Bedragen met het aantal decimalen van de begrotingsvaluta (JPY 0, EUR 2).
  const currency = useAppStore((s) => s.schedule.currency);
  const tarieven = useAppStore((s) => s.schedule.tarieven);
  return useMemo(() => ({ t, gridView, currency, tarieven }), [t, gridView, currency, tarieven]);
}

export type CellView = ReturnType<typeof useCellView>;
