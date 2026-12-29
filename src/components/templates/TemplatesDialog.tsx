import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { confirmIfcxSchema } from '@/components/common/NewerSchemaDialog';
import { runCommand } from '@/commands/buttons';
import { freeName } from '@/commands/handlers/files';
import { STABU_TEMPLATE } from '@/commands/handlers/templates';
import i18next from '@/i18n/config';
import { uiText } from '@/i18n/uiText';
import { toIfcCalcPath } from '@/services/file/desktopFiles';
import { isTauriEnvironment, saveFileAsNative, showError } from '@/services/file/nativeFileService';
import { startFromFile } from '@/services/templates/estimateTemplate';
import { getTemplate, listTemplates, sameName, type CompanyTemplateInfo } from '@/services/templates/templateStore';
import { useAppStore } from '@/state/appStore';
import { askDialog, askTemplateName, confirmTemplate } from './askTemplate';

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

const Icon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const RENAME = 'M11.5 2.5l2 2L6 12l-3 1 1-3 7.5-7.5z';
const TO_FILE = 'M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10';
const REMOVE = 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5';

/** The template as an ordinary estimate file, for instance on a shared folder. */
async function saveToFile({ id, name }: CompanyTemplateInfo): Promise<void> {
  try {
    const template = await getTemplate(id);
    if (!template) return;
    const fileName = toIfcCalcPath(null, name.replace(/[\\/:*?"<>|]/g, '-'));
    if (isTauriEnvironment()) { await saveFileAsNative(template.file, fileName); return; }
    const url = URL.createObjectURL(new Blob([template.file], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    await showError(messageOf(error));
  }
}

function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [templates, setTemplates] = useState<CompanyTemplateInfo[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setTemplates(await listTemplates()); setError(''); } catch (why) { setTemplates([]); setError(messageOf(why)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = async (templateId: string) => {
    setBusy(true);
    if (await runCommand('file.new', { templateId }) !== undefined) onClose(); else setBusy(false);
  };
  const startWithFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      if (!await confirmIfcxSchema(text, file.name)) return;
      startFromFile(text, freeName(uiText('newBudget', 'New budget')));
      onClose();
    } catch (why) {
      await showError(uiText('files.openFailed', 'Cannot open file: {{error}}', { error: messageOf(why) }));
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  const rename = async ({ id, name }: CompanyTemplateInfo) => {
    const answer = await askTemplateName({ title: uiText('pricing.rename', 'Rename'), name, templates: (templates ?? []).filter(template => template.id !== id) });
    if (answer && answer.name !== name) { await runCommand('template.rename', { id, name: answer.name }); await load(); }
  };
  const remove = async ({ id, name }: CompanyTemplateInfo) => {
    const action = uiText('pricing.remove', 'Remove');
    if (!await confirmTemplate(action, uiText('templates.removeConfirm', 'Remove the template “{{name}}” from this computer? Estimates that were made from it stay as they are.', { name }), action)) return;
    await runCommand('template.remove', { id });
    await load();
  };

  const date = (iso: string) => { const at = new Date(iso); return Number.isNaN(at.getTime()) ? '' : at.toLocaleDateString(i18n.language); };
  const button = (label: string, icon: string, template: CompanyTemplateInfo, action: (template: CompanyTemplateInfo) => Promise<void>) => (
    <button type="button" className="templates-icon" title={label} aria-label={`${label}: ${template.name}`} disabled={busy} onClick={() => void action(template)}><Icon d={icon} /></button>
  );
  const entry = (id: string, name: string, savedAt?: string) => (
    <button type="button" className="templates-start" disabled={busy} onClick={() => void start(id)}>
      <span className="templates-name">{name}</span>{savedAt && <span className="templates-date">{date(savedAt)}</span>}
    </button>
  );
  return (
    <Modal open onClose={onClose} title={uiText('templates.newFrom', 'New from template')} className="templates-dialog" helpTopic="templates">
      <div className="templates-body">
        {error && <p role="alert">{error}</p>}
        {!error && templates?.length === 0 && <p>{uiText('templates.none', 'You have no templates of your own yet.')}</p>}
        <ul className="templates-list">
          {templates?.map(template => (
            <li key={template.id}>
              {entry(template.id, template.name, template.savedAt)}
              {button(uiText('pricing.rename', 'Rename'), RENAME, template, rename)}
              {button(t('backstage:saveAs'), TO_FILE, template, saveToFile)}
              {button(uiText('pricing.remove', 'Remove'), REMOVE, template, remove)}
            </li>
          ))}
          <li>{entry(STABU_TEMPLATE, uiText('templates.stabu', 'STABU chapters (Dutch)'))}</li>
        </ul>
      </div>
      <div className="newer-schema-footer">
        <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>{uiText('templates.openFile', 'Open template file…')}</button>
        <button type="button" onClick={onClose}>{t('cancel')}</button>
        <input ref={fileInput} type="file" hidden accept=".ifcCalc,.ifcx,.ocs,.json" onChange={event => void startWithFile(event.target.files?.[0])} />
      </div>
    </Modal>
  );
}

/** Choose a template, or a file, to start a new estimate from. */
export const openTemplates = (): Promise<void> => askDialog<void>(answer => <TemplatesDialog onClose={() => answer()} />);

/** Keep the estimate in front as a template; the list then shows it. */
export async function saveAsTemplate(): Promise<void> {
  if (!useAppStore.getState().activeDocumentId) return;
  const title = uiText('templates.saveAs', 'Save as template');
  let templates: CompanyTemplateInfo[];
  try { templates = await listTemplates(); } catch (error) { await showError(messageOf(error)); return; }
  // Not the name of the estimate as a proposal: that is often the client or the address.
  let name = '';
  for (;;) {
    const answer = await askTemplateName({ title, name, templates, saving: true });
    if (!answer) return;
    name = answer.name;
    const overwrite = !!sameName(templates, name);
    if (overwrite && !await confirmTemplate(title, uiText('templates.replaceConfirm', 'Replace the template “{{name}}”?', { name }), i18next.t('common:save'))) continue;
    if (await runCommand('template.save', { ...answer, overwrite }) !== undefined) break;
  }
  await openTemplates();
}
