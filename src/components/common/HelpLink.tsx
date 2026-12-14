import { useTranslation } from 'react-i18next';
import { requestHelp } from '@/help/helpNavigation';
import './HelpLink.css';

interface HelpLinkProps {
  /** Help topic to open (an id from src/help/topics). */
  topicId: string;
  className?: string;
}

/**
 * The "Help" link in a dialog header: opens File › Help on the topic for this
 * dialog, the same as F1. It carries the same word as the Help button in the
 * title bar, so it is clear what it does (a bare "?" in a circle read as an
 * info mark). A real button, so Tab, Enter and Space work.
 */
export function HelpLink({ topicId, className }: HelpLinkProps) {
  const { t } = useTranslation('help');
  const label = t('helpOnThis');
  return (
    <button
      type="button"
      className={`help-link${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={label}
      onClick={() => requestHelp(topicId)}
    >
      <span className="help-link-mark" aria-hidden="true">?</span>
      <span className="help-link-text">{t('menu')}</span>
    </button>
  );
}

export default HelpLink;
