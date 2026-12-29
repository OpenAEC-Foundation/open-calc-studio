import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { COST_UNITS, RESOURCE_TYPE_OPTIONS } from '@/components/grid/gridConstants';
import { formatUnit } from '@/i18n/formatUnit';
import type { ResourceLibraryItem, ResourceType } from '@/types/costModel';

export const RESOURCE_TYPES = RESOURCE_TYPE_OPTIONS.filter((type): type is ResourceType => type !== '');

/** A typed unit as the app stores it: `uur` for "h" typed in English, any other one (roll, bag) as typed. */
export const unitCode = (text: string, t: TFunction): string =>
  COST_UNITS.find(unit => formatUnit(unit, t).toLowerCase() === text.trim().toLowerCase()) ?? text.trim();

/** The units of the app as suggestions for a unit field. */
export const UnitList: React.FC<{ id: string }> = ({ id }) => {
  const { t } = useTranslation();
  return <datalist id={id}>{COST_UNITS.map(unit => <option key={unit} value={formatUnit(unit, t)} />)}</datalist>;
};

/** The type of an article as a list in its row; it opens at once. */
export const OwnTypeField: React.FC<{ item: ResourceLibraryItem; onDone: (type: ResourceType | null) => void }> = ({ item, onDone }) => {
  const { t } = useTranslation();
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    select.current?.focus();
    // Not in every browser; then the second click opens it.
    try { select.current?.showPicker?.(); } catch { /* stays closed */ }
  }, []);
  return (
    <select
      ref={select}
      className="rp-cell-input"
      aria-label={`${t('type')}: ${item.description || item.code}`}
      value={item.resourceType}
      onChange={e => onDone(e.target.value as ResourceType)}
      onBlur={() => onDone(null)}
    >
      {RESOURCE_TYPES.map(type => <option key={type} value={type}>{t(`dialogs:resourceTypes.${type}`)}</option>)}
    </select>
  );
};

/** The unit of an article as a text field in its row. Empty is back to the unit of the library. */
export const OwnUnitField: React.FC<{ item: ResourceLibraryItem; list: string; onDone: (unit: string, byEnter: boolean) => void }> = ({ item, list, onDone }) => {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const shown = formatUnit(item.unit, t);
  const finish = (byEnter: boolean) => {
    const text = input.current?.value ?? '';
    // Two units can look the same in a language: untouched is unchanged.
    onDone(text === shown ? item.unit : unitCode(text, t) || (item.libraryDetails?.unit ?? item.unit), byEnter);
  };
  return (
    <input
      ref={input}
      type="text"
      autoComplete="off"
      className="rp-cell-input"
      list={list}
      aria-label={`${t('unit')}: ${item.description || item.code}`}
      defaultValue={shown}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } }}
      onBlur={() => finish(false)}
    />
  );
};
