import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import type { TariefChoice } from '@/services/calculation/tariefChoice';
import './TariefChoiceDialog.css';

/** Alles wat de vraag toont, al opgemaakt (bedragen, eenheid, soort). */
export type TariefChoiceRequest = {
  group: string;
  /** Een getypt eigen uurloon in plaats van een groep (#173). */
  ownRate?: boolean;
  unit: string;
  type: string;
  qty: string;
  norm: string;
  price: string;
  rate: string;
  before: string;
  priced: string;
  labour: string;
  after: string;
};

let resolveChoice: ((choice: TariefChoice) => void) | null = null;
let showRequest: ((request: TariefChoiceRequest | null) => void) | null = null;

/**
 * Vraagt wat een tariefgroep op een verbruiksregel moet doen. Zonder
 * zichtbaar venster (bijv. in een test zonder grid) is het antwoord
 * 'hours': dan gedraagt het grid zich zoals voorheen.
 */
export function askTariefChoice(request: TariefChoiceRequest): Promise<TariefChoice> {
  if (!showRequest) return Promise.resolve('hours');
  resolveChoice?.('cancel');
  return new Promise((resolve) => {
    resolveChoice = resolve;
    showRequest?.(request);
  });
}

function answer(choice: TariefChoice) {
  showRequest?.(null);
  const resolve = resolveChoice;
  resolveChoice = null;
  resolve?.(choice);
}

export default function TariefChoiceDialog() {
  const { t } = useTranslation(['grid', 'common']);
  const [request, setRequest] = useState<TariefChoiceRequest | null>(null);

  useEffect(() => {
    showRequest = setRequest;
    return () => {
      if (showRequest === setRequest) showRequest = null;
      resolveChoice?.('cancel');
      resolveChoice = null;
    };
  }, []);

  const r = request;
  return (
    <Modal
      open={!!r}
      onClose={() => answer('cancel')}
      title={r ? (r.ownRate ? t('grid:tariefChoice.titleRate', r) : t('grid:tariefChoice.title', { group: r.group })) : ''}
      className="tarief-choice-dialog"
      helpTopic="columns-ui2"
    >
      {r && (
        <>
          <div className="tarief-choice-body">
            <p>{t('grid:tariefChoice.now', r)}</p>
            <p>{t(r.ownRate ? 'grid:tariefChoice.questionRate' : 'grid:tariefChoice.question', r)}</p>
            <button type="button" className="tarief-choice-option" autoFocus onClick={() => answer('separate')}>
              <span className="tarief-choice-option-title">{t('grid:tariefChoice.separate')}</span>
              <span className="tarief-choice-option-hint">{t(r.ownRate ? 'grid:tariefChoice.separateHintRate' : 'grid:tariefChoice.separateHint', { ...r, count: t('grid:columns.quantity') })}</span>
            </button>
            <button type="button" className="tarief-choice-option" onClick={() => answer('hours')}>
              <span className="tarief-choice-option-title">{t('grid:tariefChoice.hours')}</span>
              <span className="tarief-choice-option-hint">{t('grid:tariefChoice.hoursHint', r)}</span>
            </button>
          </div>
          <div className="tarief-choice-footer">
            <button type="button" className="tarief-choice-cancel" onClick={() => answer('cancel')}>
              {t('common:cancel')}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
