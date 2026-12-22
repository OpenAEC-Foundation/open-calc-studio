import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import Modal from './Modal';
import { getPortalTarget } from '@/lib/hostRoot';
import { uiText } from '@/i18n/uiText';
import { IFCX_SCHEMA_VERSION } from '@/services/ifcx/schemaVersion';
import { ifcxSchemaConflict, ifcxSchemaOf, isNewerSchema } from '@/services/ifcx/schemaOf';
import './NewerSchemaDialog.css';

function NewerSchemaDialog({ fileName, version, warnings, onAnswer }: { fileName: string; version: string; warnings: string[]; onAnswer: (open: boolean) => void }) {
  const { t } = useTranslation(['common', 'backstage']);
  const [open, setOpen] = useState(true);
  const answer = (value: boolean) => { setOpen(false); onAnswer(value); };
  return (
    <Modal open={open} onClose={() => answer(false)} title={t('common:open')} className="newer-schema-dialog" helpTopic="save-and-recover">
      <div className="newer-schema-body">
        <dl>
          <dt>{t('backstage:file')}</dt><dd>{fileName}</dd>
          <dt>{uiText('files.ifcxSchema', 'IFCX schema')}</dt><dd>{version}</dd>
          <dt>{uiText('files.ifcxSchemaOwn', 'This version of Calc')}</dt><dd>{IFCX_SCHEMA_VERSION}</dd>
        </dl>
        {warnings.map((warning) => <p key={warning}>{warning}</p>)}
      </div>
      <div className="newer-schema-footer">
        <button type="button" onClick={() => answer(false)}>{t('common:cancel')}</button>
        <button type="button" className="primary" autoFocus onClick={() => answer(true)}>{t('common:open')}</button>
      </div>
    </Modal>
  );
}

/**
 * Vraagt of een bestand met een nieuwere schemaversie dan deze Calc (#222), of met twee
 * verschillende schemaversies (#232), toch open moet.
 * Elk ander bestand gaat zonder vraag door. `false` = de gebruiker annuleert.
 */
export function confirmIfcxSchema(content: string, fileName: string): Promise<boolean> {
  const version = ifcxSchemaOf(content);
  const conflict = ifcxSchemaConflict(content);
  const warnings = [
    ...(version && isNewerSchema(version) ? [uiText('files.ifcxSchemaNewer', 'This file uses a newer schema version than this version of Calc. You may not see everything that is in it.')] : []),
    ...(conflict ? [conflict] : []),
  ];
  if (!version || warnings.length === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const el = document.createElement('div');
    getPortalTarget().appendChild(el);
    const root = createRoot(el);
    let done = false;
    root.render(<NewerSchemaDialog fileName={fileName} version={version} warnings={warnings} onAnswer={(open) => {
      if (done) return;
      done = true;
      resolve(open);
      // Na de huidige render opruimen; unmount tijdens een event-handler waarschuwt React.
      queueMicrotask(() => { root.unmount(); el.remove(); });
    }} />);
  });
}
