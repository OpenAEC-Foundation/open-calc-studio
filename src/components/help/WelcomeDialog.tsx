import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import './HelpTour.css'; // the buttons of the tour cards: the welcome is the first card of that family
import './WelcomeDialog.css';

interface WelcomeDialogProps {
  /** The user wants the tour. */
  onTour: () => void;
  /** No tour now: closed, Escape or "No, thanks". */
  onClose: () => void;
}

/**
 * The welcome of a first start (see `help/welcome.ts`): the offer to be shown
 * around. One question, two answers. It looks like the cards of the tour it
 * leads to, not like a settings dialog, and the tour itself starts at its
 * first part of the screen instead of saying the same once more.
 */
export default function WelcomeDialog({ onTour, onClose }: WelcomeDialogProps) {
  const { t } = useTranslation('help');
  return (
    <Modal open onClose={onClose} title={t('welcomeTitle')} className="welcome-dialog">
      <div className="welcome-dialog-body">
        <p>{t('welcomeText')}</p>
        <p className="welcome-dialog-later">{t('welcomeLater', { help: t('menu') })}</p>
      </div>
      <div className="welcome-dialog-actions">
        <button type="button" className="help-tour-btn" onClick={onClose}>{t('welcomeNo')}</button>
        <button type="button" className="help-tour-btn help-tour-primary" autoFocus onClick={onTour}>{t('tourStart')}</button>
      </div>
    </Modal>
  );
}
