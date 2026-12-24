import { useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import '@/components/common/NewerSchemaDialog.css';
import { getPortalTarget } from '@/lib/hostRoot';
import { uiText } from '@/i18n/uiText';
import { sameName, type CompanyTemplateInfo } from '@/services/templates/templateStore';
import './templates.css';

/** Show a dialog and wait for its answer; the first answer counts. */
export function askDialog<T>(dialog: (answer: (value: T) => void) => ReactNode): Promise<T> {
  return new Promise(resolve => {
    const element = document.createElement('div');
    getPortalTarget().appendChild(element);
    const root = createRoot(element);
    let done = false;
    root.render(dialog(value => {
      if (done) return;
      done = true;
      resolve(value);
      // After this render: unmounting inside an event handler makes React warn.
      queueMicrotask(() => { root.unmount(); element.remove(); });
    }));
  });
}

interface NameQuestion {
  title: string;
  name: string;
  /** Names that are taken. */
  templates: readonly CompanyTemplateInfo[];
  /** Saving: ask about the quantities too, and a name that is taken replaces that template after a question. */
  saving?: boolean;
}
export interface NameAnswer { name: string; keepQuantities: boolean }

function NameDialog({ title, name: first, templates, saving, onAnswer }: NameQuestion & { onAnswer: (answer: NameAnswer | null) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(first);
  const [keepQuantities, setKeepQuantities] = useState(true);
  const taken = sameName(templates, name);
  const ready = !!name.trim() && (saving || !taken);
  const submit = (event: FormEvent) => { event.preventDefault(); if (ready) onAnswer({ name: name.trim(), keepQuantities }); };
  return (
    <Modal open onClose={() => onAnswer(null)} title={title} className="template-ask" helpTopic="templates">
      <form onSubmit={submit}>
        <div className="templates-body">
          <label>{uiText('revisions.name', 'Name')}
            <input type="text" value={name} autoFocus onChange={event => setName(event.target.value)} />
          </label>
          {taken && <p role="status">{uiText('templates.exists', 'There is already a template with this name.')}</p>}
          {saving && <>
            <label className="template-check">
              <input type="checkbox" checked={keepQuantities} onChange={event => setKeepQuantities(event.target.checked)} />
              {uiText('templates.keepQuantities', 'Keep the quantities')}
            </label>
            <p>{uiText('templates.leftOut', 'Project data, client, versions and links to drawings and models are left out. Descriptions and notes stay as they are.')}</p>
          </>}
        </div>
        <div className="newer-schema-footer">
          <button type="button" onClick={() => onAnswer(null)}>{t('cancel')}</button>
          <button type="submit" className="primary" disabled={!ready}>{t('save')}</button>
        </div>
      </form>
    </Modal>
  );
}

export const askTemplateName = (question: NameQuestion): Promise<NameAnswer | null> =>
  askDialog(answer => <NameDialog {...question} onAnswer={answer} />);

function ConfirmDialog({ title, text, action, onAnswer }: { title: string; text: string; action: string; onAnswer: (yes: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Modal open onClose={() => onAnswer(false)} title={title} className="template-ask" helpTopic="templates">
      <div className="templates-body"><p>{text}</p></div>
      <div className="newer-schema-footer">
        <button type="button" onClick={() => onAnswer(false)}>{t('cancel')}</button>
        <button type="button" className="primary" onClick={() => onAnswer(true)}>{action}</button>
      </div>
    </Modal>
  );
}

/** A question in the app itself: the question of the browser does not wait for the answer everywhere. */
export const confirmTemplate = (title: string, text: string, action: string): Promise<boolean> =>
  askDialog(answer => <ConfirmDialog title={title} text={text} action={action} onAnswer={answer} />);
