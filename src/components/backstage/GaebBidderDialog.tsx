import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { uiText } from '@/i18n/uiText';
import type { GaebBidder } from '@/services/export/gaebX84Exporter';
import './GaebBidderDialog.css';

interface Props {
  open: boolean;
  /** Voorinvulling uit de bedrijfsgegevens. */
  initial: GaebBidder;
  onCancel: () => void;
  onConfirm: (bidder: GaebBidder) => void;
}

/**
 * De inschrijver van een GAEB X84-aanbieding (#197). Naam, adres, postcode
 * en plaats zijn verplicht in het GAEB-schema; wat je hier invult gaat terug
 * naar de bedrijfsgegevens, zodat het de volgende keer klaarstaat.
 */
export default function GaebBidderDialog({ open, initial, onCancel, onConfirm }: Props) {
  const { t } = useTranslation('common');
  const [bidder, setBidder] = useState<GaebBidder>(initial);
  useEffect(() => { if (open) setBidder(initial); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key: keyof GaebBidder) => (e: React.ChangeEvent<HTMLInputElement>) => setBidder((b) => ({ ...b, [key]: e.target.value }));
  const complete = !!(bidder.name.trim() && bidder.street.trim() && bidder.postalCode.trim() && bidder.city.trim());
  const field = (key: keyof GaebBidder, label: string, required: boolean, max: number, type = 'text') => (
    <label className="gaeb-bidder-row">
      <span>{label}{required && ' *'}</span>
      <input type={type} value={bidder[key] ?? ''} maxLength={max} required={required} onChange={set(key)} autoFocus={key === 'name'} />
    </label>
  );
  return (
    <Modal open={open} onClose={onCancel} title={uiText('export.gaebBidderTitle', 'Bidder for the GAEB bid')} className="gaeb-bidder-dialog" helpTopic="export">
      <form className="gaeb-bidder-body" onSubmit={(e) => { e.preventDefault(); if (complete) onConfirm(bidder); }}>
        <p>{uiText('export.gaebBidderIntro', 'A GAEB bid names the company that submits it. These details are saved with your company details.')}</p>
        {field('name', t('company'), true, 160)}
        {field('street', t('postalAddress'), true, 40)}
        <div className="gaeb-bidder-pair">
          {field('postalCode', uiText('export.gaebPostalCode', 'Postal code'), true, 20)}
          {field('city', uiText('export.gaebCity', 'City'), true, 40)}
        </div>
        {field('phone', t('phone'), false, 20, 'tel')}
        {field('email', t('email'), false, 256, 'email')}
        <div className="gaeb-bidder-footer">
          <button type="button" onClick={onCancel}>{t('cancel')}</button>
          <button type="submit" disabled={!complete}>{uiText('export.gaebExport', 'Export bid')}</button>
        </div>
      </form>
    </Modal>
  );
}
