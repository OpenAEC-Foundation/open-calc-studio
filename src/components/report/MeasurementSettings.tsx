import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { roundHalfUp } from '@/services/calculation/priceRounding';
import { formatDecimals } from '@/utils/formatting';
import {
  MAX_MEASUREMENT_DECIMALS,
  MEASUREMENT_DECIMALS,
  measurementDecimalsOf,
} from '@/services/measurement/measurementLines';
import { ProjectDataCard, measurementIcon } from './ProjectDataCard';

/** Voorbeeldgetal in de keuzelijst: hoe een uitkomst er met zoveel decimalen uitziet. */
const EXAMPLE = 12.3456789;
const CHOICES = Array.from({ length: MAX_MEASUREMENT_DECIMALS + 1 }, (_, d) => d);

/**
 * Afmetingenstaat per project (#139): het aantal decimalen waarop de
 * uitkomst van elke meetregel en de som worden afgerond. Een andere keuze
 * rekent alle posten met meetregels meteen opnieuw door (zie
 * `setSchedule`), in één stap ongedaan te maken.
 */
export const MeasurementSettings: React.FC = () => {
  const { t } = useTranslation();
  const decimals = useAppStore((s) => measurementDecimalsOf(s.schedule));
  const id = useId();

  const change = (next: number) => {
    const state = useAppStore.getState();
    if (next === measurementDecimalsOf(state.schedule)) return;
    // `null` in de stap = er stond geen instelling; ongedaan maken zet hem dan weer weg.
    state.pushHistory(state.items, t('measurementSettings.undo'), undefined, { measurementDecimals: state.schedule.measurementDecimals ?? null });
    // 3 is de standaard: dan geen instelling, zodat het bestand en de BC3-export blijven als vanouds.
    state.setSchedule({ measurementDecimals: next === MEASUREMENT_DECIMALS ? undefined : next });
    state.updateDocument(state.activeDocumentId, { isModified: true });
  };

  const example = (d: number) => formatDecimals(roundHalfUp(EXAMPLE, d), d, d);
  const label = (d: number) => `${d} (${example(d)})${d === MEASUREMENT_DECIMALS ? ` · ${t('measurementSettings.default')}` : ''}`;

  return (
    <ProjectDataCard
      id="measurement"
      icon={measurementIcon}
      title={t('measurementSettings.title')}
      summary={t('measurementSettings.summary', { decimals })}
      defaultOpen={decimals !== MEASUREMENT_DECIMALS}
    >
      <label className="prop-label" htmlFor={`${id}-decimals`}>{t('measurementSettings.decimals')}</label>
      <select
        id={`${id}-decimals`}
        className="prop-input"
        value={decimals}
        aria-describedby={`${id}-help`}
        onChange={(e) => change(Number(e.target.value))}
      >
        {CHOICES.map((d) => <option key={d} value={d}>{label(d)}</option>)}
      </select>
      <div id={`${id}-help`} style={{ marginTop: 4, color: 'var(--theme-text-secondary)', fontSize: 11 }}>
        {t('measurementSettings.help')}
      </div>
    </ProjectDataCard>
  );
};
