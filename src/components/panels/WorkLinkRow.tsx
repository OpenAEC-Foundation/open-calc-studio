import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { runCommand } from '@/commands/buttons';
import { useAppStore } from '@/state/appStore';
import { modelWorks, workName } from '@/services/ifcx/projectWorks';
import { ownWorkPath } from '@/services/ifcx/work';
import type { CostItem } from '@/types/costModel';

/** De werkzaamheid van de gekozen post, met Ontkoppelen (#249). Zonder koppeling staat er niets. */
export function WorkLinkRow({ item }: { item: CostItem }) {
  const { t } = useTranslation(['grid', 'dialogs']);
  const schedule = useAppStore((s) => s.schedule);
  const items = useAppStore((s) => s.items);
  const references = item.workReferences ?? [];
  // De werkzaamheid die Calc zelf bij een modelkoppeling schrijft: die komt en gaat met die koppeling.
  const mayFollowModel = item.quantityLink?.source === 'ifc' || item.quantityOrigin?.source === 'ifc';
  const own = useMemo(() => (mayFollowModel ? modelWorks(schedule, items).get(item.id) : undefined), [mayFollowModel, schedule, items, item.id]);
  const rows = references.length ? references : own ? [{ work: own.path }] : [];
  if (rows.length === 0) return null;
  return (
    <div style={{ marginBottom: 8 }}>
      <div className="prop-label">{t('grid:work.label')}</div>
      {rows.map(({ work, elements }, index) => {
        const found = schedule.ifcx?.works?.find((entry) => entry.path === work) ?? (own?.path === work ? own : undefined);
        const followsModel = !!own && work === ownWorkPath(item.id) && !elements;
        return (
          <div key={`${work}-${index}`} className="prop-value" style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ overflowWrap: 'anywhere' }}>
              {found ? workName(found) : work}
              {elements && ` · ${t('grid:work.elements', { count: elements.length })}`}
              {followsModel && ` · ${t('grid:work.fromModel')}`}
            </span>
            {!followsModel && (
              <button type="button" className="oa-button oa-button--quiet oa-button--compact" title={t('grid:work.unlink')}
                onClick={() => void runCommand('work.unlink', { rowId: item.id, workId: work }, t('grid:work.unlink'))}>{t('dialogs:costItemPicker.unlink')}</button>
            )}
          </div>
        );
      })}
    </div>
  );
}
