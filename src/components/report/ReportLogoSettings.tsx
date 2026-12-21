import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { isTauriEnvironment } from '@/services/file/nativeFileService';
import { createLogoImage, createLogoImageFromPath } from '@/services/offerte/imageService';
import { rememberLogos, setRememberLogos } from '@/services/company/rememberLogos';
import './ReportLogoSettings.css';

type Side = 'logoLeft' | 'logoRight';

function LogoField({ side, label }: { side: Side; label: string }) {
  const { t } = useTranslation();
  const logo = useAppStore(s => s.companyInfo[side]);
  const input = useRef<HTMLInputElement>(null);
  const [failedFile, setFailedFile] = useState('');
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState('');
  const action = logo ? t('reportLogo.remove') : t('undo');

  function updateLogo(value: string) {
    const state = useAppStore.getState();
    state.setCompanyInfo({ ...state.companyInfo, [side]: value });
    state.updateDocument(state.activeDocumentId, { isModified: true });
    rememberLogos();
    setRemoved(value ? '' : logo);
    setFailedFile('');
  }

  async function choose(file?: File) {
    if (!file && !isTauriEnvironment()) {
      input.current?.click();
      return;
    }
    const documentId = useAppStore.getState().activeDocumentId;
    setBusy(true);
    try {
      let thumbnail: string;
      if (file) {
        thumbnail = await createLogoImage(file);
      } else {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const path = await open({ multiple: false, filters: [{ name: t('images'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
        if (!path) return;
        thumbnail = await createLogoImageFromPath(path);
      }
      if (useAppStore.getState().activeDocumentId === documentId) updateLogo(thumbnail);
    } catch {
      setFailedFile(file?.name ?? label);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="report-logo-field" role="group" aria-label={label}>
      <strong>{label}</strong>
      <div className="report-logo-frame">
        <div className="report-logo-preview">
          {logo ? (
            <img src={logo.startsWith('data:') ? logo : `data:image/png;base64,${logo}`} alt={label} />
          ) : (
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <circle cx="8" cy="9" r="1.5" />
              <path d="m3 17 5-4 3 2 5-5 5 5" />
            </svg>
          )}
        </div>
        <div className="report-logo-actions">
          <button type="button" disabled={busy} onClick={() => void choose()}
            aria-label={`${t('reportLogo.choose')} — ${label}`}>
            {t('reportLogo.choose')}…
          </button>
          {(logo || removed) && (
            <button type="button" className={logo ? 'report-logo-remove' : 'report-logo-undo'}
              title={action} aria-label={`${action} — ${label}`}
              disabled={busy} onClick={() => updateLogo(logo ? '' : removed)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {logo ? (
                  <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
                ) : (
                  <path d="M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3" />
                )}
              </svg>
            </button>
          )}
        </div>
      </div>
      {failedFile && <div role="alert">{t('workspace.files.openFailed', { error: failedFile })}</div>}
      <input ref={input} hidden type="file" accept=".jpg,.jpeg,.png,.webp"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void choose(file);
        }}
      />
    </div>
  );
}

export function ReportLogoSettings() {
  const { t } = useTranslation();
  const documentId = useAppStore(s => s.activeDocumentId);
  const remember = useAppStore(s => !!s.settings.reportLogoRemember);
  const [showOptions, setShowOptions] = useState(false);
  return (
    <div key={documentId} className="report-logo-settings">
      <button type="button" className="report-logo-gear" aria-expanded={showOptions}
        aria-controls="report-logo-options" title={t('reportLogo.settings')} aria-label={t('reportLogo.settings')}
        onClick={() => setShowOptions(v => !v)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
      </button>
      <LogoField side="logoLeft" label={t('reportLogo.left')} />
      <LogoField side="logoRight" label={t('reportLogo.right')} />
      {showOptions && (
        <div id="report-logo-options" className="report-logo-options">
          <label>
            <input type="checkbox" checked={remember} onChange={e => setRememberLogos(e.target.checked)} />
            {t('reportLogo.remember')}
          </label>
        </div>
      )}
    </div>
  );
}
