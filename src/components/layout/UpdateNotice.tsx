import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { isAutomatedBrowser } from '@/help/welcome';
import { findUpdate, markUpdateShown, openReleasePage, wasUpdateShown } from '@/services/system/updateNotice';
import './UpdateNotice.css';

/** Time for the start to settle: the welcome, a recovery question or a file that opens goes first. */
const WINDOW_DELAY_MS = 3000;

/** A newer version (#331): a text in the title bar, and a window that opens by itself once per version. */
export function UpdateNotice() {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // A second window of the same session has the same news.
    if (new URLSearchParams(window.location.search).has('file') || isAutomatedBrowser()) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void findUpdate().then((found) => {
      if (gone || !found) return;
      setVersion(found);
      if (wasUpdateShown(found)) return;
      timer = setTimeout(() => {
        // Never on top of another dialog; then it opens at the next start.
        if (document.querySelector('[aria-modal="true"]')) return;
        markUpdateShown(found);
        setOpen(true);
      }, WINDOW_DELAY_MS);
    });
    return () => { gone = true; clearTimeout(timer); };
  }, []);

  if (!version) return null;
  const show = () => { markUpdateShown(version); setOpen(true); };
  const download = () => { setOpen(false); void openReleasePage(version); };
  return (
    <>
      <button type="button" className="titlebar-text-btn titlebar-update-btn" onClick={show} tabIndex={-1}>
        {t('updateNotice.button', { version })}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('updateNotice.title', { version })} className="update-dialog">
        <div className="update-dialog-body">
          <p>{t('updateNotice.body', { current: __APP_VERSION__ })}</p>
          <p>{t('updateNotice.installer')}</p>
        </div>
        <div className="update-dialog-footer">
          <button type="button" onClick={() => setOpen(false)}>{t('close')}</button>
          <button type="button" className="primary" autoFocus onClick={download}>{t('download')}</button>
        </div>
      </Modal>
    </>
  );
}
