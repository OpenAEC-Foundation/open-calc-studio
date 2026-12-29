import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '@/components/common/ExcelCellPicker.css'; // shared .modal-footer / .modal-btn
import '../panels/panels.css';
import Modal from '@/components/common/Modal';
import { COST_UNITS, RESOURCE_TYPE_OPTIONS } from '@/components/grid/gridConstants';
import { formatUnit } from '@/i18n/formatUnit';
import { uiText } from '@/i18n/uiText';
import { addOwnArticle } from '@/services/pricing/ownPrices';
import type { ResourceType } from '@/types/costModel';
import { parsePriceInput } from './OwnPriceField';

const TYPES = RESOURCE_TYPE_OPTIONS.filter((type): type is ResourceType => type !== '');

/** An article of your own for the price library: stored on this computer in the library "Own resources". */
export const OwnArticleDialog: React.FC<{ currency: string; onAdded: (itemId: string) => void; onClose: () => void }> = ({ currency, onAdded, onClose }) => {
  const { t } = useTranslation();
  const id = useId();
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [resourceType, setResourceType] = useState<ResourceType>('materiaal');
  const [unit, setUnit] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<{ field?: 'description' | 'price'; text: string } | null>(null);
  const busy = useRef(false);
  const descriptionRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);

  /** The unit as the app stores it: `uur` for "h" typed in English. */
  const unitCode = (text: string) => COST_UNITS.find(u => formatUnit(u, t).toLowerCase() === text.trim().toLowerCase()) ?? (text.trim() || 'st');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    if (!description.trim()) {
      setError({ field: 'description', text: uiText('pricing.ownArticleNeedsDescription', 'Enter a description.') });
      descriptionRef.current?.focus();
      return;
    }
    const amount = parsePriceInput(price);
    if (amount === undefined) {
      setError({ field: 'price', text: uiText('pricing.ownPriceInvalid', 'Enter a number of 0 or more.') });
      priceRef.current?.focus();
      return;
    }
    busy.current = true;
    try {
      onAdded(await addOwnArticle({ code: code.trim(), description: description.trim(), resourceType, unit: unitCode(unit), price: amount }, currency));
    } catch (failed) {
      // The form stays open, so nothing has to be typed again.
      setError({ text: failed instanceof Error ? failed.message : String(failed) });
    } finally {
      busy.current = false;
    }
  };
  const invalid = (field: 'description' | 'price') => (error?.field === field ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {});
  const typed = (set: (value: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setError(null); };

  return (
    <Modal open onClose={onClose} title={uiText('pricing.ownArticleAdd', 'Add own resource')} className="own-article-dialog" helpTopic="price-libraries">
      <form onSubmit={e => void save(e)} noValidate>
        <div className="own-article-fields">
          <label htmlFor={`${id}-code`}>{t('code')}</label>
          <input id={`${id}-code`} type="text" autoComplete="off" value={code} onChange={typed(setCode)} />
          <label htmlFor={`${id}-description`}>{t('description')}</label>
          <input ref={descriptionRef} id={`${id}-description`} type="text" autoComplete="off" autoFocus aria-required="true" {...invalid('description')} value={description} onChange={typed(setDescription)} />
          <label htmlFor={`${id}-type`}>{t('type')}</label>
          <select id={`${id}-type`} value={resourceType} onChange={e => setResourceType(e.target.value as ResourceType)}>
            {TYPES.map(type => <option key={type} value={type}>{t(`dialogs:resourceTypes.${type}`)}</option>)}
          </select>
          <label htmlFor={`${id}-unit`}>{t('unit')}</label>
          {/* The units of the app as suggestions, any other one (roll, bag) as typed. Empty is the unit shown: pieces. */}
          <input id={`${id}-unit`} type="text" autoComplete="off" list={`${id}-units`} placeholder={formatUnit('st', t)} value={unit} onChange={typed(setUnit)} />
          <datalist id={`${id}-units`}>{COST_UNITS.map(u => <option key={u} value={formatUnit(u, t)} />)}</datalist>
          <label htmlFor={`${id}-price`}>{t('price')} ({currency})</label>
          <input ref={priceRef} id={`${id}-price`} type="text" inputMode="decimal" autoComplete="off" {...invalid('price')} value={price} onChange={typed(setPrice)} />
          {error && <p id={`${id}-error`} role="alert" className="own-article-error">{error.text}</p>}
        </div>
        <div className="modal-footer">
          <button type="button" className="modal-btn modal-btn-secondary" onClick={onClose}>{t('cancel')}</button>
          <button type="submit" className="modal-btn modal-btn-primary">{t('save')}</button>
        </div>
      </form>
    </Modal>
  );
};
