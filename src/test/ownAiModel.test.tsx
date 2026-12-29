import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ChatPanel } from '@/components/chat/ChatPanel';
import SettingsDialog from '@/components/settings/SettingsDialog';
import { onPreferencesRequest } from '@/components/settings/openPreferences';
import { describeOwnModelError, pricesFromModel, usableOwnModel, type OwnModel } from '@/services/assistant/ownModel';
import desktopActions from '@/services/mcp/desktopActions.json';
import { serializeProject } from '@/services/file/fileService';
import { createDefaultItems } from '@/data/defaultBudget';
import { changeLanguage } from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { localStore } from '@/utils/browserStorage';
import { loadSettings } from '@/utils/settings';

const saved = vi.hoisted(() => ({ set: vi.fn(async (_key: string, _value: unknown) => {}) }));
vi.mock('@/utils/store', () => ({ storeGet: async () => null, storeSet: saved.set, storeDelete: async () => {} }));

const KEY = 'sk-ant-do-not-store-this';
const CLAUDE: OwnModel = { provider: 'anthropic', address: '', model: 'claude-opus-5-5' };
const LOCAL: OwnModel = { provider: 'local', address: '', model: 'llama3.3' };
const initial = useAppStore.getState();
const desktop = window as unknown as { __TAURI_INTERNALS__?: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } };

let root: Root, node: HTMLDivElement;
/** The desktop side, by command. */
let answers: Record<string, (args: Record<string, unknown>) => unknown>;
const invoke = vi.fn(async (command: string, args: Record<string, unknown>) => answers[command]?.(args));
const callsOf = (command: string) => invoke.mock.calls.filter(call => call[0] === command).map(call => call[1]);

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState({ ...initial, chats: {}, accountsUser: null, settings: { ...initial.settings, assistantEnabled: true } }, true);
  useAppStore.getState().addDocument({ id: 'doc', items: createDefaultItems() });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  answers = { ai_model_has_key: () => false, ai_model_ask: () => ({ text: 'OK', truncated: false }) };
  desktop.__TAURI_INTERNALS__ = { invoke };
  invoke.mockClear(); saved.set.mockClear();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount()); node.remove();
  localStore.removeItem('ocs-model-tip-closed');
  delete desktop.__TAURI_INTERNALS__;
});

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const click = (selector: string) => act(async () => find(selector).click());
async function enter(selector: string, value: string) {
  const field = find<HTMLInputElement>(selector);
  const kind = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(kind.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
const connect = (aiModel: OwnModel | null) => useAppStore.setState(state => ({ settings: { ...state.settings, aiModel } }));

describe('the assistant with an AI model of your own', () => {
  const openChat = () => act(async () => root.render(<ChatPanel embedded />));
  const lastMessage = () => useAppStore.getState().chats.doc.slice(-1)[0];
  async function ask(question: string) {
    await enter('.chat-input', question);
    await click('.chat-send');
    await vi.waitFor(() => expect(lastMessage().status).not.toBe('pending'));
  }

  it('the tip about connecting a model closes for good; the line on who gets the estimate does not close', async () => {
    await openChat();
    await click('.chat-model-note-close');
    await act(async () => root.unmount());
    root = createRoot(node);
    await openChat();
    expect(document.querySelector('.chat-model-note')).toBeNull();
    await act(async () => connect(CLAUDE));
    expect(find('.chat-model-note').textContent).toContain('Claude');
    expect(document.querySelector('.chat-model-note-close')).toBeNull();
  });

  it('sends the question and the estimate through the desktop side, without a key', async () => {
    connect(CLAUDE);
    await openChat();
    await ask('What stands out?');
    const [request] = callsOf('ai_model_ask');
    expect(request.choice).toEqual(CLAUDE);
    expect(request.messages).toEqual([{ role: 'user', content: 'What stands out?' }]);
    expect(request.system).toContain('Huidige begroting');
    expect(request.system).toContain('verzin nooit een prijs');
    expect(request.key).toBeUndefined();
    expect(lastMessage().content).toBe('OK');
  });

  it('says before the first question who gets the estimate', async () => {
    const note = async (model: OwnModel | null) => { await act(async () => connect(model)); return find('.chat-model-note').textContent; };
    await openChat();
    expect(await note(null)).toContain('No AI model is connected');
    expect(await note(CLAUDE)).toContain('goes to Claude (Anthropic), together with the estimate');
    expect(await note({ provider: 'other', address: 'https://ai.example.com/v1', model: 'm' })).toContain('goes to ai.example.com');
    expect(await note(LOCAL)).toContain('stay on this computer');
    // Ollama passes these on to its own servers.
    expect(await note({ ...LOCAL, model: 'gpt-oss:120b-cloud' })).toContain('goes to Ollama');
  });

  it('opens the tab in Preferences from the panel', async () => {
    const opened = vi.fn();
    const stop = onPreferencesRequest(opened);
    await openChat();
    await click('.chat-model-note button');
    stop();
    expect(opened).toHaveBeenCalledWith('aiModel');
  });

  it('shows an error as an answer, without a proposal', async () => {
    connect(CLAUDE);
    answers.ai_model_ask = () => { throw { code: 'quota', detail: '' }; };
    await openChat();
    await ask('What stands out?');
    expect(lastMessage()).toMatchObject({ status: 'error', content: expect.stringContaining('Your credit with Claude (Anthropic) is used up') });
  });

  it('points out the prices that come from the model and changes nothing by itself', async () => {
    connect(CLAUDE);
    const store = useAppStore.getState();
    store.addItem(store.addChapter(null));
    const items = useAppStore.getState().items;
    const parent = items.find(item => item.rowType === 'begrotingspost')!.nr;
    const line = (omschrijving: string, prijs?: number) => ({ type: 'add_regel', onderNr: parent, omschrijving, aantal: 1, eenheid: 'm³', prijs, resourceType: 'materiaal' });
    answers.ai_model_ask = () => ({ text: `Done.\n\`\`\`ocs-acties\n${JSON.stringify({ acties: [line('Asked', 145.5), line('Made up', 7391.27), line('Open')] })}\n\`\`\``, truncated: false });
    await openChat();
    await ask('Add concrete at 145,50');
    expect(lastMessage().proposalStatus).toBe('ready');
    expect(lastMessage().content).toContain('Check these prices');
    expect(lastMessage().content).toContain('Made up');
    expect(lastMessage().content).not.toMatch(/Asked|Open/);
    expect(useAppStore.getState().items).toBe(items);
  });

  it('offers no key and no link in a browser', async () => {
    delete desktop.__TAURI_INTERNALS__;
    connect(CLAUDE);
    await openChat();
    expect(find('.chat-model-note').textContent).toContain('desktop program');
    expect(find('.chat-model-note button:not(.chat-model-note-close)')).toBeNull();
    await ask('What is the total?');
    expect(invoke).not.toHaveBeenCalled();
    expect(lastMessage().status).toBe('done');
  });
});

describe('Preferences > AI model', () => {
  const close = vi.fn();
  const openSettings = async () => {
    close.mockClear();
    await act(async () => root.render(<SettingsDialog open tab="aiModel" theme="light" onClose={close} onThemeChange={vi.fn()} />));
  };
  const chooseClaude = async () => { await openSettings(); await enter('[name=aiProvider]', 'anthropic'); await enter('[name=aiKey]', KEY); };

  it('gives the key only to the credential store and keeps it out of everything that is saved', async () => {
    await chooseClaude();
    await click('.settings-btn-primary');
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
    expect(callsOf('ai_model_set_key')).toEqual([{ choice: CLAUDE, key: KEY }]);
    expect(useAppStore.getState().settings.aiModel).toEqual(CLAUDE);

    const state = useAppStore.getState();
    const keeps = {
      settings: saved.set.mock.calls,
      store: state,
      estimate: serializeProject(state.schedule, state.items),
      localStorage: Object.entries({ ...window.localStorage }),
      sessionStorage: Object.entries({ ...window.sessionStorage }),
    };
    expect(saved.set).toHaveBeenCalled();
    for (const [place, content] of Object.entries(keeps)) expect(JSON.stringify(content), place).not.toContain(KEY);
  });

  it('keeps the window open when the credential store refuses the key', async () => {
    answers.ai_model_set_key = () => { throw { code: 'keyStore', detail: 'locked' }; };
    await chooseClaude();
    await click('.settings-btn-primary');
    await vi.waitFor(() => expect(find('.settings-error').textContent).toContain('locked'));
    expect(close).not.toHaveBeenCalled();
    expect(useAppStore.getState().settings.aiModel).toBeUndefined();
  });

  it('tests the typed key without saving it, and says what is wrong', async () => {
    await chooseClaude();
    await click('[name=aiTest]');
    await vi.waitFor(() => expect(find('.settings-test-result').textContent).toContain('claude-opus-5-5 answers'));
    expect(callsOf('ai_model_ask')[0]).toMatchObject({ choice: CLAUDE, key: KEY });
    expect(callsOf('ai_model_set_key')).toHaveLength(0);

    answers.ai_model_ask = () => { throw { code: 'key', detail: '' }; };
    await click('[name=aiTest]');
    await vi.waitFor(() => expect(find('.settings-error').textContent).toContain('missing or not accepted'));
    expect(find('.settings-test-result').textContent).toBe('');
  });

  it('does not save a connection without a model name', async () => {
    await openSettings();
    await enter('[name=aiProvider]', 'local');
    await click('.settings-btn-primary');
    expect(close).not.toHaveBeenCalled();
    expect(find('[name=aiKey]')).toBeNull();
    await enter('[name=aiModel]', 'llama3.3');
    await click('.settings-btn-primary');
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
    expect(useAppStore.getState().settings.aiModel).toEqual(LOCAL);
    expect(callsOf('ai_model_set_key')).toHaveLength(0);
  });

  it('shows that there is a key, never the key, and can remove it', async () => {
    connect(CLAUDE);
    answers.ai_model_has_key = () => true;
    await openSettings();
    await vi.waitFor(() => expect(find('.settings-link')).not.toBeNull());
    expect(find<HTMLInputElement>('[name=aiKey]').value).toBe('');
    await click('.settings-link');
    await enter('[name=aiProvider]', 'none');
    await enter('[name=aiProvider]', 'openai');
    // Another choice drops the removal: that was for the key of Claude.
    expect(find('.settings-link')).not.toBeNull();
    await enter('[name=aiProvider]', 'other');
    await enter('[name=aiAddress]', 'https://ai.example.com/v1');
    await enter('[name=aiModel]', 'm');
    await vi.waitFor(() => expect(find('.settings-link')).not.toBeNull());
    await click('.settings-link');
    await click('.settings-btn-primary');
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
    expect(callsOf('ai_model_set_key')).toEqual([{ choice: { provider: 'other', address: 'https://ai.example.com/v1', model: 'm' }, key: '' }]);
  });

  it('only explains it in a browser', async () => {
    delete desktop.__TAURI_INTERNALS__;
    await openSettings();
    expect(find('.settings-content').textContent).toContain('desktop program');
    expect(document.querySelectorAll('.settings-content input, .settings-content select')).toHaveLength(0);
  });
});

describe('own model details', () => {
  it('names the problem and what to do', () => {
    const text = (code: string, own = CLAUDE, detail = '') => describeOwnModelError(own, { code, detail });
    expect(text('address')).toContain('https://');
    expect(text('key')).toContain('The key for Claude (Anthropic)');
    expect(text('unreachable', LOCAL)).toContain('No answer from http://localhost:11434');
    expect(text('model')).toContain('does not know the model claude-opus-5-5');
    expect(text('quota')).toContain('used up');
    expect(text('busy')).toContain('Try again');
    expect(text('tooLarge')).toContain('too large');
    expect(text('other', CLAUDE, 'HTTP 500')).toContain('HTTP 500');
    expect(describeOwnModelError(CLAUDE, new Error('no such command'))).toContain('no such command');
  });

  it('finds prices that are not in the question or the estimate', () => {
    const line = (prijs: number | undefined, eenheid = 'm²') => ({ type: 'add_regel', omschrijving: 'x', eenheid, prijs });
    const found = (action: { type: string }, question = '') => pricesFromModel([action], [question], [{ nr: '1', normUnitPrice: 12.5 }]).length;
    expect(found(line(99))).toBe(1);
    expect(found(line(12.5))).toBe(0);
    expect(found(line(undefined))).toBe(0);
    expect(found(line(55, 'uur'))).toBe(0);
    for (const question of ['voor € 1.234,56', 'at 1,234.56', 'for 1 234,56', 'at 1234.56']) expect(found(line(1234.56), question)).toBe(0);
    const update = { type: 'update', nr: '1', veld: 'prijs', waarde: 13.75 };
    expect(pricesFromModel([update], ['10% more'], [])).toEqual([{ name: '1', price: 13.75 }]);
    expect(found({ ...update, veld: 'aantal' } as { type: string })).toBe(0);
  });

  it('cannot be set by another program: it decides where the estimate goes', () => {
    expect(JSON.stringify(desktopActions)).toContain('showChatBubble');
    expect(JSON.stringify(desktopActions)).not.toContain('aiModel');
    expect(JSON.stringify(desktopActions)).not.toContain('assistantEnabled');
  });

  it('ignores incomplete settings', () => {
    expect(usableOwnModel(undefined)).toBeNull();
    expect(usableOwnModel({ ...CLAUDE, model: ' ' })).toBeNull();
    expect(usableOwnModel({ provider: 'other', address: '', model: 'm' })).toBeNull();
    expect(usableOwnModel({ ...CLAUDE, provider: 'else' as never })).toBeNull();
  });

  it('removes the key that earlier versions read from the browser storage', async () => {
    localStore.setItem('ocs-anthropic-key', KEY);
    await loadSettings();
    expect(localStore.getItem('ocs-anthropic-key')).toBeNull();
  });
});
