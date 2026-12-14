import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import '@/components/common/ExcelCellPicker.css'; // shared .modal-footer / .modal-btn styles
import './WelcomeDialog.css';

interface WelcomeDialogProps {
  /** The user wants the tour. */
  onTour: () => void;
  /** No tour now: closed, Escape or "No, thanks". */
  onClose: () => void;
}

/**
 * The welcome of a first start (see `help/welcome.ts`): what the program is
 * for, and the offer to be shown around. One question, two answers.
 */
export default function WelcomeDialog({ onTour, onClose }: WelcomeDialogProps) {
  const { t } = useTranslation('help');
  return (
    <Modal open onClose={onClose} title={t('welcomeTitle')} className="welcome-dialog">
      <div className="welcome-dialog-body">
        <p>{t('welcomeText')}</p>
        <p className="welcome-dialog-later">{t('welcomeLater', { help: t('menu') })}</p>
      </div>
      <div className="modal-footer">
        <div style={{ flex: 1 }} />
        <button type="button" className="modal-btn modal-btn-secondary" onClick={onClose}>{t('welcomeNo')}</button>
        <button type="button" className="modal-btn modal-btn-primary" autoFocus onClick={onTour}>{t('tourStart')}</button>
      </div>
    </Modal>
  );
}
