import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CLAUDE_MODELS, OLLAMA_ADDRESS, askOwnModel, describeOwnModelError, hasOwnModelKey, ownModelAvailable, ownModelPrivacy, saveOwnModelKey, usableOwnModel,
  type OwnModel, type OwnModelProvider,
} from '@/services/assistant/ownModel';

/** The form of Preferences > AI model. `key` is what was typed; a saved key is never read back. */
export interface AiModelDraft {
  provider: OwnModelProvider | 'none';
  address: string;
  model: string;
  key: string;
  removeKey: boolean;
}
export function aiModelDraft(saved: OwnModel | null | undefined): AiModelDraft {
  return { provider: 'none', address: '', model: '', ...usableOwnModel(saved), key: '', removeKey: false };
}
const choiceOf = (draft: AiModelDraft): OwnModel | null =>
  draft.provider === 'none' ? null : { provider: draft.provider, address: draft.address.trim(), model: draft.model.trim() };

/**
 * Put the key in the credential store and give back what goes in the settings: the model, without the key.
 * Throws the text for the user.
 */
export async function saveAiModel(draft: AiModelDraft): Promise<OwnModel | null> {
  const choice = choiceOf(draft);
  if (choice && choice.provider !== 'local' && (draft.key.trim() || draft.removeKey)) {
    await saveOwnModelKey(choice, draft.key.trim()).catch(error => { throw new Error(describeOwnModelError(choice, error)); });
  }
  return choice;
}

const NOTE = { fontSize: 11, margin: '4px 0 10px', color: 'var(--theme-dialog-content-secondary)' };

export function AiModelSettings({ draft, onChange, saveError, formRef }: {
  draft: AiModelDraft;
  onChange: (draft: AiModelDraft) => void;
  saveError: string;
  formRef: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation('settings');
  const id = useId();
  const [hasKey, setHasKey] = useState(false);
  const [test, setTest] = useState<{ busy?: boolean; ok?: string; error?: string }>({});
  // Only the last test counts: the form may have changed in the meantime.
  const testRun = useRef(0);
  const available = ownModelAvailable();
  const { provider, address } = draft;
  const change = (part: Partial<AiModelDraft>) => { testRun.current++; setTest({}); onChange({ ...draft, ...part }); };

  useEffect(() => {
    let current = true;
    setHasKey(false);
    if (available && provider !== 'none' && provider !== 'local') {
      hasOwnModelKey({ provider, address, model: '' }).then(found => { if (current) setHasKey(found); }, () => { /* an address that is not complete yet */ });
    }
    return () => { current = false; };
  }, [available, provider, address]);

  if (!available) return <div className="settings-section"><h3>{t('tabs.aiModel')}</h3><p style={NOTE}>{t('aiModel.desktopOnly')}</p></div>;

  const choice = choiceOf(draft);
  const savedKey = hasKey && !draft.removeKey;
  const runTest = async () => {
    if (!choice || !formComplete(formRef.current)) return;
    const run = ++testRun.current;
    setTest({ busy: true });
    // A typed key is tried before it is saved; '' = without the saved key.
    const key = draft.key.trim() || (draft.removeKey ? '' : undefined);
    const result = await askOwnModel(choice, '', [{ role: 'user', content: 'Reply with OK.' }], key)
      .then(() => ({ ok: t('aiModel.testOk', { model: choice.model }) }), error => ({ error: describeOwnModelError(choice, error) }));
    if (run === testRun.current) setTest(result);
  };

  return (
    <div className="settings-section" ref={formRef}>
      <h3>{t('tabs.aiModel')}</h3>
      <div className="settings-row">
        <label className="settings-label" htmlFor={`${id}-provider`}>{t('aiModel.connection')}</label>
        <select id={`${id}-provider`} name="aiProvider" className="settings-select settings-field" value={provider}
          onChange={e => change({ provider: e.target.value as AiModelDraft['provider'], address: '', model: e.target.value === 'anthropic' ? CLAUDE_MODELS[0] : '', key: '', removeKey: false })}>
          <option value="none">{t('aiModel.none')}</option>
          <option value="anthropic">Claude (Anthropic)</option>
          <option value="openai">OpenAI</option>
          <option value="local">{t('aiModel.local')}</option>
          <option value="other">{t('aiModel.other')}</option>
        </select>
      </div>
      {choice && <>
        {(provider === 'local' || provider === 'other') && <div className="settings-row">
          <label className="settings-label" htmlFor={`${id}-address`}>{t('aiModel.address')}</label>
          <input id={`${id}-address`} name="aiAddress" className="settings-select settings-field" type="text" spellCheck={false} autoComplete="off" required={provider === 'other'}
            placeholder={provider === 'local' ? OLLAMA_ADDRESS : 'https://…/v1'} value={address} onChange={e => change({ address: e.target.value, removeKey: false })} />
        </div>}
        <div className="settings-row">
          <label className="settings-label" htmlFor={`${id}-model`}>{t('aiModel.model')}</label>
          <input id={`${id}-model`} name="aiModel" className="settings-select settings-field" type="text" spellCheck={false} autoComplete="off" required
            list={provider === 'anthropic' ? `${id}-models` : undefined} value={draft.model} onChange={e => change({ model: e.target.value })} />
          {provider === 'anthropic' && <datalist id={`${id}-models`}>{CLAUDE_MODELS.map(name => <option key={name} value={name} />)}</datalist>}
        </div>
        {provider !== 'local' && <>
          <div className="settings-row">
            <label className="settings-label" htmlFor={`${id}-key`}>{t('aiModel.key')}</label>
            <input id={`${id}-key`} name="aiKey" className="settings-select settings-field" type="password" autoComplete="off" required={provider !== 'other' && !savedKey}
              placeholder={savedKey ? t('aiModel.keySaved') : ''} value={draft.key} onChange={e => change({ key: e.target.value })} />
          </div>
          <p style={NOTE}>{t('aiModel.keyHelp')}{savedKey && <>{' '}<button type="button" className="settings-link" onClick={() => change({ key: '', removeKey: true })}>{t('aiModel.removeKey')}</button></>}</p>
        </>}
        <p style={NOTE}>{ownModelPrivacy(choice)}</p>
        <div className="settings-row settings-check">
          <button type="button" className="settings-btn settings-btn-secondary" name="aiTest" disabled={test.busy} onClick={() => void runTest()}>{t('aiModel.test')}</button>
          <span className="settings-test-result" role="status">{test.busy ? '…' : test.ok}</span>
        </div>
      </>}
      {(saveError || test.error) && <p className="settings-error" role="alert">{saveError || test.error}</p>}
    </div>
  );
}

/** The browser points out the first field that is still empty. */
export function formComplete(form: HTMLElement | null): boolean {
  return [...(form?.querySelectorAll('input') ?? [])].every(field => field.reportValidity());
}
