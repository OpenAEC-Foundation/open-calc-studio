import React from 'react';
import { uiText } from '@/i18n/uiText';
import { isLoadFailure, loadFailureText } from '@/utils/loadFailure';
import Modal from './Modal';
import './ExcelCellPicker.css'; // shared .modal-footer / .modal-btn

export { isLoadFailure };

interface Props {
  /** Closes the part that could not be loaded (the tutorial, the tour). */
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Around a part that is loaded on demand. When it cannot be fetched, a small
 * message says so, and the rest of the app (with the open estimate) stays.
 * Without it the error reached the app-wide error screen, which threw away
 * what was on screen. Other errors still go up to that screen.
 */
export class LoadFailureBoundary extends React.Component<Props, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error == null) return this.props.children;
    if (!isLoadFailure(error)) throw error;
    const t = (key: string, english: string) => uiText(`loadFailure.${key}`, english);
    return (
      <Modal open onClose={this.props.onClose} title={t('title', 'This part could not be loaded')} className="load-failure-dialog">
        <p style={{ margin: '12px 16px', maxWidth: 420, lineHeight: 1.5 }}>
          {loadFailureText(error)}
        </p>
        <div className="modal-footer">
          <button type="button" className="modal-btn modal-btn-secondary" onClick={this.props.onClose}>{t('close', 'Close')}</button>
          <button type="button" className="modal-btn modal-btn-primary" onClick={() => window.location.reload()}>{t('reload', 'Reload page')}</button>
        </div>
      </Modal>
    );
  }
}
