import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAppStore } from '@/state/appStore';
import { captureRecovery, holdRecoveryLock, listAbandonedRecovery, recoveryAvailable, removeRecovery, restoreRecovery, writeRecovery, recoveryWindowId, type RecoveryRecord } from '@/services/file/recovery';
import { uiText } from '@/i18n/uiText';
import { completeLegacyDraftMigration } from '@/components/mobile/mobileDraft';

// Het tijdstip van de laatste herstelopslag staat in de statusbalk: als eigen balk schoof het scherm tijdens het werk omlaag.
let lastSavedAt = '';
const savedListeners = new Set<() => void>();
function publishSavedAt(value: string) { lastSavedAt = value; savedListeners.forEach(listener => listener()); }
function subscribeSavedAt(listener: () => void) { savedListeners.add(listener); return () => { savedListeners.delete(listener); }; }

/** Quiet confirmation for the status bar; empty while nothing has been saved. */
export function RecoverySavedStatus() {
  const savedAt = useSyncExternalStore(subscribeSavedAt, () => lastSavedAt);
  if (!savedAt) return null;
  return <>
    <div className="status-separator" />
    <div className="status-item status-recovery">
      <span className="status-item-label">{uiText('recovery.saved', 'Recovery saved')} · {new Date(savedAt).toLocaleTimeString()}</span>
    </div>
  </>;
}

/** One journal per live window; an old journal is removed only by explicit choice. */
export function RecoveryBar() {
  const [id] = useState(recoveryWindowId);
  const [records, setRecords] = useState<RecoveryRecord[]>([]);
  const [error, setError] = useState('');
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    if (!recoveryAvailable()) return;
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined, pendingSince = 0;
    // Eerst het eigen levenssignaal, dan alleen journalen van vensters die er niet meer zijn (knownbug 119).
    holdRecoveryLock(id);
    void listAbandonedRecovery(id).then(result => { if (!disposed) setRecords(result); }).catch(e => { if (!disposed) setError(String(e)); });
    const flush = () => {
      if (timer) clearTimeout(timer); pendingSince = 0;
      // Capture now, then serialize commits so an older write cannot win a race.
      let record: RecoveryRecord | null;
      try { record = captureRecovery(id); } catch (e) { setError(String(e)); publishSavedAt(''); return; }
      pending.current = pending.current.then(async () => {
        if (record) { await writeRecovery(record); completeLegacyDraftMigration(); } else await removeRecovery(id);
        if (!disposed) { setError(''); publishSavedAt(record?.savedAt ?? ''); }
      }).catch(e => { if (!disposed) { setError(String(e)); publishSavedAt(''); } });
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      if (!pendingSince) pendingSince = Date.now();
      timer = setTimeout(flush, Math.min(800, Math.max(0, 5000 - (Date.now() - pendingSince))));
    };
    const unsubscribe = useAppStore.subscribe((s, p) => {
      if (s.items !== p.items || s.schedule !== p.schedule || s.documents !== p.documents || s.subSheets !== p.subSheets || s.offerte !== p.offerte || s.companyInfo !== p.companyInfo || s.projectInfo !== p.projectInfo || s.snapshots !== p.snapshots) schedule();
    });
    schedule(); window.addEventListener('pagehide', flush);
    return () => { disposed = true; if (timer) clearTimeout(timer); unsubscribe(); window.removeEventListener('pagehide', flush); };
  }, [id]);
  async function choose(record: RecoveryRecord, restore: boolean) {
    try {
      if (restore) restoreRecovery(record);
      pending.current = pending.current.then(async () => {
        if (restore) {
          const checkpoint = captureRecovery(id);
          if (!checkpoint) throw Error('No recovery checkpoint was captured.');
          await writeRecovery(checkpoint);
        }
        await removeRecovery(record.id);
      });
      await pending.current;
      setRecords(current => current.filter(r => r.id !== record.id)); setError('');
    } catch (e) { pending.current = Promise.resolve(); setError(String(e)); }
  }
  if (!error && !records.length) return null;
  return <aside className="oa-banner recovery-bar" aria-label={uiText('recovery.title', 'Recovery')}>
    {error && <div role="alert">{uiText('recovery.failed', 'Recovery could not be saved. Save your estimate to a file.')} {error}</div>}
    {records.map(record => {
      const text = `${uiText('recovery.available', 'Recoverable estimates:')} ${record.documents.map(d => d.fileName).join(', ')} · ${new Date(record.savedAt).toLocaleString()}`;
      return <div key={record.id} className="recovery-row">
        <span className="recovery-row-text" title={text}>{text}</span>
        <button className="oa-button oa-button--compact" onClick={() => void choose(record, true)}>{uiText('recovery.restore', 'Restore as new estimates')}</button>
        <button className="oa-button oa-button--compact" onClick={() => void choose(record, false)}>{uiText('recovery.discard', 'Discard recovery')}</button>
      </div>;
    })}
  </aside>;
}
