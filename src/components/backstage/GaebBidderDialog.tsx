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
  /** What the export will report (no price, changed quantity ...), shown before Export. */
  warnings?: string[];
  onCancel: () => void;
  onConfirm: (bidder: GaebBidder) => void;
}

const isComplete = (b: GaebBidder) => !!(b.name.trim() && b.street.trim() && b.postalCode.trim() && b.city.trim());

/**
 * De inschrijver van een GAEB X84-aanbieding (#197). Zijn je bedrijfsgegevens
 * compleet, dan vraagt het venster alleen "klopt dit?"; anders, of na
 * "Wijzigen", toont het de velden. Naam, adres, postcode en plaats zijn
 * verplicht in het GAEB-schema; wat je invult gaat terug naar je bedrijfsgegevens.
 */
export default function GaebBidderDialog({ open, initial, warnings = [], onCancel, onConfirm }: Props) {
  const { t } = useTranslation('common');
  const [bidder, setBidder] = useState<GaebBidder>(initial);
  const [editing, setEditing] = useState(!isComplete(initial));
  useEffect(() => { if (open) { setBidder(initial); setEditing(!isComplete(initial)); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key: keyof GaebBidder) => (e: React.ChangeEvent<HTMLInputElement>) => setBidder((b) => ({ ...b, [key]: e.target.value }));
  const complete = isComplete(bidder);
  const field = (key: keyof GaebBidder, label: string, required: boolean, max: number, type = 'text') => (
    <label className="gaeb-bidder-row">
      <span>{label}{required && ' *'}</span>
      <input type={type} value={bidder[key] ?? ''} maxLength={max} required={required} onChange={set(key)} autoFocus={key === 'name'} />
    </label>
  );
  return (
    <Modal open={open} onClose={onCancel} title={uiText('export.gaebBidderTitle', 'Bidder for the GAEB bid')} className="gaeb-bidder-dialog" helpTopic="export">
      <form className="gaeb-bidder-body" onSubmit={(e) => { e.preventDefault(); if (complete) onConfirm(bidder); }}>
        {editing ? (
          <>
            <p className="gaeb-bidder-lead">{uiText('export.gaebBidderIntro', 'A GAEB bid names the company that submits it. These details are saved with your company details.')}</p>
            {field('name', t('company'), true, 160)}
            {field('street', t('projectInfo.companyStreet'), true, 40)}
            <div className="gaeb-bidder-pair">
              {field('postalCode', t('projectInfo.companyPostalCode'), true, 20)}
              {field('city', t('projectInfo.companyCity'), true, 40)}
            </div>
            {field('phone', t('phone'), false, 30, 'tel')}
            {field('email', t('email'), false, 256, 'email')}
          </>
        ) : (
          <>
            <p className="gaeb-bidder-lead">{uiText('export.gaebBidderCheck', 'The bid is submitted in the name of:')}</p>
            <div className="gaeb-bidder-summary">
              <address>
                <strong>{bidder.name}</strong>
                <span>{bidder.street}</span>
                <span>{bidder.postalCode} {bidder.city}</span>
                {bidder.phone && <span>{bidder.phone}</span>}
                {bidder.email && <span>{bidder.email}</span>}
              </address>
              <button type="button" className="gaeb-bidder-change" onClick={() => setEditing(true)}>{uiText('export.gaebBidderChange', 'Change')}</button>
            </div>
          </>
        )}
        {warnings.length > 0 && (
          <div className="gaeb-bidder-warnings">
            <div className="gaeb-bidder-warnings__head">{uiText('export.gaebWarnings', 'Check before you export:')}</div>
            <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        )}
        <div className="gaeb-bidder-footer">
          <button type="button" onClick={onCancel}>{t('cancel')}</button>
          <button type="submit" disabled={!complete} autoFocus={!editing}>{uiText('export.gaebExport', 'Export bid')}</button>
        </div>
      </form>
    </Modal>
  );
}
