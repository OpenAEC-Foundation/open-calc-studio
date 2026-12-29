import { uiText } from '@/i18n/uiText';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import i18next from 'i18next';
import { buildAssistantSystemPrompt } from '@/services/assistant/promptLanguage';
import { localStore } from '@/utils/browserStorage';
import { useAppStore } from '@/state/appStore';
import { buildBudgetContext, ACTIE_PROTOCOL, hasUnclosedActionBlock, parseActies, parseLocalBudgetCommand, validateActies } from '@/services/assistant/assistantActions';
import { stageAssistantProposal, summarizeAssistantProposal, applyAssistantProposal, discardAssistantProposal, canUndoAssistantProposal, undoAssistantProposal } from '@/services/assistant/assistantProposal';
import { ProposalPreview } from './ProposalPreview';
import { begrotenKennis } from '@/services/assistant/begrotenKennis';
import { localAnswer, localAddLineExample, type LocalAnswerContext } from '@/services/assistant/localAnswer';
import { askOwnModel, describeOwnModelError, modelPriceNote, ownModelAvailable, ownModelPrivacy, pricesFromModel, usableOwnModel } from '@/services/assistant/ownModel';
import { requestPreferences } from '@/components/settings/openPreferences';
import { regelHours } from '@/services/calculation/labourHours';
import { variantItems } from '@/services/grid/variantScope';
import { withVariantAmounts } from '@/services/grid/variantTotals';
import { OPENAEC_ENABLED, allowsExternalServices } from '@/services/buildFlags';
import { formatMoneyKeepZero, formatMoneyWhole } from '@/utils/formatting';
import './ChatPanel.css';

import type { ChatMessage } from '@/state/slices/chatSlice';
import type { AssistantActie } from '@/services/assistant/assistantActions';

const EMPTY_MESSAGES: ChatMessage[] = [];
/**
 * Hoeveel eerdere berichten meegaan naar de AI. Een lang gesprek ging vroeger volledig
 * mee en liep zo over de contextlimiet (knownbug 173).
 */
const MAX_HISTORY_MESSAGES = 20;

/** De laatste berichten van het gesprek, beginnend met een vraag van de gebruiker. */
function recentHistory(messages: ChatMessage[]): ChatMessage[] {
  const recent = messages.filter(m => m.status !== 'pending').slice(-MAX_HISTORY_MESSAGES);
  const firstUser = recent.findIndex(m => m.role === 'user');
  return firstUser < 0 ? [] : recent.slice(firstUser);
}

// Bedragen in de valuta van de begroting en de notatie van de app-taal
// (issue #65); er wordt niets omgerekend.
const budgetCurrency = () => useAppStore.getState().schedule.currency;
function formatPrice(value: unknown): string {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? formatMoneyKeepZero(n, budgetCurrency()) : String(value);
}
/** Afgerond op hele eenheden, voor de lokale overzichten. */
const formatWholeMoney = (value: number) => formatMoneyWhole(value, budgetCurrency());

function describeProposal(action: AssistantActie): string {
  switch (action.type) {
    case 'add_hoofdstuk': return uiText('chat.chapter', 'New chapter: {{code}} {{description}}', { code: String(action.code ?? ''), description: String(action.omschrijving ?? '') });
    case 'add_post': return uiText('chat.post', 'New item under {{parent}}: {{description}}', { parent: String(action.onderNr), description: String(action.omschrijving ?? '') });
    case 'add_regel': return uiText('chat.line', 'New line under {{parent}}: {{quantity}} {{unit}} {{description}}{{price}}', { parent: String(action.onderNr), quantity: String(action.aantal ?? '?'), unit: String(action.eenheid ?? 'st'), description: String(action.omschrijving ?? ''), price: action.prijs != null ? ` @ ${formatPrice(action.prijs)}` : '' });
    case 'update': return uiText('chat.update', 'No. {{number}}: {{field}} → {{value}}', { number: action.nr, field: uiText('chat.fields.' + String(action.veld), String(action.veld)), value: action.waarde });
    case 'verwijder': return uiText('chat.delete', 'Remove no. {{number}}, including child rows', { number: String(action.nr) });
    default: return String(action.type);
  }
}

/** Het antwoord liep tegen `max_tokens` aan; het actieblok is dan onvolledig (knownbug 170). */
class TruncatedAnswerError extends Error {}
/** An error of the user's own model; its message is already the text for the user. */
class OwnModelError extends Error {}

/**
 * Maakt van een ruwe AI-aanroepfout een specifieke, diagnosticeerbare melding.
 * Toont altijd de echte statuscode + servermelding, zodat duidelijk is of het
 * om login, tokens, de verbinding of een serverfout (AI-bridge) gaat.
 */
function describeAiError(err: unknown): string {
  if (err instanceof TruncatedAnswerError) return i18next.t('chat.errTruncated');
  if (err instanceof OwnModelError) return err.message;
  const raw = String((err as { message?: string })?.message ?? err ?? '').trim();
  const status = raw.match(/\bgaf (\d{3})\b/)?.[1] ?? raw.match(/\b(40\d|41\d|42\d|50\d)\b/)?.[1] ?? null;
  // Servermelding uit een JSON-body, bv. {"message":"AI bridge exited 1: ..."}
  let serverMsg = '';
  const jsonStart = raw.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const j = JSON.parse(raw.slice(jsonStart)) as { message?: string; error?: string };
      serverMsg = String(j.message ?? j.error ?? '');
    } catch { /* geen JSON-body */ }
  }
  const detail = serverMsg || raw || i18next.t('chat.unknownError');

  if (status === '401' || /niet ingelogd|geen refresh_token|log opnieuw in|invalid_grant/i.test(raw)) {
    return i18next.t('chat.errNotSignedIn', { detail });
  }
  if (status === '402' || /insufficient credits/i.test(raw)) {
    return i18next.t('chat.errNoCredits');
  }
  if (!status && /onbereikbaar|sending request|connection|econn|timed out|failed to connect|dns|refused/i.test(raw)) {
    return i18next.t('chat.errNoConnection', { detail });
  }
  if (status && status.startsWith('5')) {
    return i18next.t('chat.errServer', { status, detail });
  }
  return i18next.t('chat.errGeneric', { statusSuffix: status ? ` (${status})` : '', detail });
}

/** The tip about connecting a model was closed on this computer; it stays away. */
const MODEL_TIP_KEY = 'ocs-model-tip-closed';

export function ChatPanel({ embedded = false }: { embedded?: boolean }) {
  const { t, i18n } = useTranslation();
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const toggleChatPanel = useAppStore(s => s.toggleChatPanel);
  const activeDocId = useAppStore(s => s.activeDocumentId);
  const activeDocName = useAppStore(s => s.documents.find(d => d.id === s.activeDocumentId)?.fileName);
  const firstPostNr = useAppStore(s => s.items.find(i => i.rowType === 'begrotingspost')?.nr);
  // Het voorbeeld toont de prijs in de begrotingsvaluta; opnieuw tekenen bij een wissel.
  useAppStore(s => s.schedule.currency);
  const accountsUser = useAppStore(s => s.accountsUser);
  const aiCredits = useAppStore(s => s.aiCredits);
  const accountsAiComplete = useAppStore(s => s.accountsAiComplete);
  const accountsLoadCredits = useAppStore(s => s.accountsLoadCredits);

  // Chatgeschiedenis komt per begroting (document-id) uit de store, zodat elke
  // tab z'n eigen gesprek heeft en het bewaard blijft bij tab-wissels.
  const messages = useAppStore(s => s.chats[activeDocId] ?? EMPTY_MESSAGES);
  const appendChatMessage = useAppStore(s => s.appendChatMessage);
  const updateChatMessage = useAppStore(s => s.updateChatMessage);
  const clearChat = useAppStore(s => s.clearChat);
  // Keep the batch undo button in sync with subsequent edits and undo/redo.
  useAppStore(s => s.items);
  useAppStore(s => s.undoStack);
  const pendingCount = messages.filter(m => m.status === 'pending').length;
  // Zonder AI-dienst beantwoordt de assistent alleen vragen uit de begroting zelf;
  // een vrije opdracht als "verhoog met 10%" bieden we dan niet als voorbeeld aan,
  // en de voorbeeldregel alleen als de lokale grammatica hem in deze taal begrijpt.
  const canConnectModel = ownModelAvailable();
  const savedModel = useAppStore(s => s.settings.aiModel);
  const [modelTipClosed, setModelTipClosed] = useState(() => localStore.getItem(MODEL_TIP_KEY) === '1');
  const own = useMemo(() => (canConnectModel ? usableOwnModel(savedModel) : null), [canConnectModel, savedModel]);
  const accountAi = allowsExternalServices() && OPENAEC_ENABLED && !!accountsUser;
  const aiAvailable = !!own || accountAi;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Creditsaldo tonen zodra de gebruiker met een OpenAEC-account is ingelogd
  useEffect(() => {
    if (accountsUser) void accountsLoadCredits();
  }, [accountsUser, accountsLoadCredits]);

  // Klein, statisch system-prompt. Bij de OpenAEC-bridge gaat dit als
  // command-line-argument mee (cmd.exe limiteert dat tot ~8K), dus de grote,
  // dynamische begrotingsinhoud zit NIET hier maar in het user-bericht (stdin).
  const buildSystemPrompt = useCallback(() => {
    return buildAssistantSystemPrompt(i18n.language, ACTIE_PROTOCOL);
  }, [i18n.language]);

  // Dynamische context (vakkennis + actuele begroting) — gaat in het
  // user-bericht zodat het niet tegen de command-line-limiet van de bridge aanloopt.
  const buildContextBlock = useCallback(() => {
    const store = useAppStore.getState();
    const staartItems = store.items.filter(i => i.rowType.startsWith('staart_'));
    return `${begrotenKennis(store.schedule.currency)}

Huidige begroting:
${buildBudgetContext(store.schedule, store.items)}
Staartkosten: ${staartItems.map(s => `${s.description} ${s.staartPercentage ?? ''}%`).join(', ') || '(geen)'}`;
  }, []);

  /** Bereken het ruwe assistent-antwoord. Alle context is op verzendmoment
   *  vastgelegd (snapshot), zodat een lopende vraag klopt ook als de gebruiker
   *  intussen van tab wisselt of een tweede vraag stelt. */
  const computeAnswer = useCallback(async (
    text: string,
    historyText: string,
    chatHistory: { role: 'user' | 'assistant'; content: string }[],
    contextBlock: string,
    local: Omit<LocalAnswerContext, 'formatMoney'>,
  ): Promise<string> => {
    // (1) A model of the user's own: a deliberate choice, so it goes before the account.
    if (own) {
      const answer = await askOwnModel(own, `${buildSystemPrompt()}\n\n${contextBlock}`, [...chatHistory, { role: 'user', content: text }])
        .catch(error => { throw new OwnModelError(describeOwnModelError(own, error)); });
      if (answer.truncated || hasUnclosedActionBlock(answer.text)) throw new TruncatedAnswerError();
      return answer.text || i18next.t('chat.noAnswer');
    }

    // (2) OpenAEC-account
    if (accountAi) {
      const prompt = `${contextBlock}\n\n${historyText}\n\nAssistent:`;
      const answer = await accountsAiComplete(prompt, buildSystemPrompt());
      if (hasUnclosedActionBlock(answer)) throw new TruncatedAnswerError();
      return answer || i18next.t('chat.noAnswer');
    }

    // (3) geen AI — lokaal antwoord uit de snapshot
    const localActions = parseLocalBudgetCommand(text);
    if (localActions) return `${uiText('chat.localProposal', 'I propose one estimate line. Check the details, then click Apply.')}\n\n\`\`\`ocs-acties\n${JSON.stringify({ acties: localActions })}\n\`\`\``;
    return localAnswer(text, { ...local, formatMoney: formatWholeMoney });
  }, [own, accountAi, accountsAiComplete, buildSystemPrompt]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    // Zonder open document hoort de chat bij niets (knownbug 172).
    if (!text || !activeDocId) return;

    // Alles vastleggen op verzendmoment → correct bij tab-wissel én concurrency
    const docId = activeDocId;
    const store = useAppStore.getState();
    const contextBlock = buildContextBlock();
    const shown = withVariantAmounts(variantItems(store.items, store.schedule), store.items, store.schedule);
    const chapters = shown.filter(i => i.rowType === 'chapter' && i.depth === 0)
      .map(c => ({ code: c.code, description: c.description, total: c.total }));
    const bvo = store.schedule?.projectProperties?.find((p: any) => p.name === 'BVO')?.value ?? undefined;
    const hours = shown.reduce((sum: number, it) => sum + (it.rowType === 'regel' ? regelHours(it) : 0), 0);
    const priorMessages = recentHistory(store.chats[docId] ?? []);
    const historyText = priorMessages
      .map(m => `${m.role === 'user' ? 'Gebruiker' : 'Assistent'}: ${m.content}`)
      .concat(`Gebruiker: ${text}`).join('\n\n');
    const chatHistory = priorMessages
      .map(m => ({ role: m.role, content: m.content }));

    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: 'user', content: text, timestamp: Date.now(), status: 'done' };
    const pendingId = crypto.randomUUID();
    appendChatMessage(docId, userMsg);
    appendChatMessage(docId, { id: pendingId, role: 'assistant', content: '', timestamp: Date.now(), status: 'pending' });
    setInput('');

    try {
      const raw = await computeAnswer(text, historyText, chatHistory, contextBlock, { chapters, bvo, hours });
      const { acties, cleanText } = parseActies(raw);
      const errors = validateActies(acties, store.items);
      const questions = [...priorMessages.filter(m => m.role === 'user').map(m => m.content), text];
      const priceNote = errors.length ? '' : modelPriceNote(pricesFromModel(acties, questions, store.items), formatPrice);
      const inhoud = [cleanText || (acties.length ? '' : raw), priceNote, errors.map(error => `✖ ${error}`).join('\n')].filter(Boolean).join('\n\n');
      updateChatMessage(docId, pendingId, {
        content: inhoud || (acties.length ? uiText('proposal.review', 'Review the proposed estimate changes.') : i18next.t('chat.noAnswer')),
        status: 'done',
        ...(acties.length && !errors.length ? { proposedActions: acties, proposal: summarizeAssistantProposal(stageAssistantProposal(acties, docId, store.items, store.schedule)), proposalStatus: 'ready' as const } : {}),
      });
    } catch (err: any) {
      updateChatMessage(docId, pendingId, { content: describeAiError(err), status: 'error' });
    }
  }, [input, activeDocId, buildContextBlock, computeAnswer, appendChatMessage, updateChatMessage]);

  const applyProposal = (msg: ChatMessage) => {
    if (!msg.proposal) return;
    try {
      const proposal = applyAssistantProposal(msg.proposal.id);
      updateChatMessage(activeDocId, msg.id, { content: `${msg.content}\n\n${proposal.results.join('\n')}`, proposalStatus: 'applied', proposedActions: undefined });
    } catch (error) {
      updateChatMessage(activeDocId, msg.id, { content: `${msg.content}\n\n${(error as Error).message}`, proposalStatus: 'stale' });
    }
  };
  const undoProposal = (msg: ChatMessage) => {
    if (!msg.proposal) return;
    try { undoAssistantProposal(msg.proposal.id); updateChatMessage(activeDocId, msg.id, { proposalStatus: 'undone' }); }
    catch (error) { updateChatMessage(activeDocId, msg.id, { content: `${msg.content}\n${(error as Error).message}` }); }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Enter bevestigt tijdens IME-invoer (Japans, Chinees, …) eerst de tekens (knownbug 172).
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className={`chat-panel${embedded ? ' chat-panel-embedded' : ''}`} data-help-topic="assistant">
      <div className="chat-header">
        <div className="chat-header-titles">
          <span className="chat-title"><span aria-hidden="true">✨ </span>{t('chat.title')}</span>
          <span className="chat-subtitle" title={activeDocName}>{activeDocName ? t('chat.workingIn', { name: activeDocName }) : t('chat.noDocument')}</span>
        </div>
        {OPENAEC_ENABLED && accountsUser && aiCredits != null && (
          <span
            className="chat-credits"
            title={t('chat.creditsTitle')}
          >
            {t('chat.tokens', { amount: aiCredits.toLocaleString(i18next.resolvedLanguage || 'en') })}
          </span>
        )}
        <button className="chat-close chat-clear" type="button" onClick={() => clearChat(activeDocId)} disabled={!messages.length || pendingCount > 0} title={t('chat.clear')} aria-label={t('chat.clear')}><span aria-hidden="true">🗑</span></button>
        {!embedded && <button className="chat-close" type="button" onClick={toggleChatPanel} title={t('close')} aria-label={t('close')}><span aria-hidden="true">✕</span></button>}
      </div>
      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-message chat-assistant">
            <div className="chat-bubble">{t('chat.welcome')}</div>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.id} className={`chat-message chat-${msg.role}`}>
            {msg.status === 'pending' ? (
              <div className="chat-bubble chat-typing">{t('chat.thinking')}</div>
            ) : (
              <div className={`chat-bubble${msg.status === 'error' ? ' chat-error' : ''}`}>
                <div>{msg.content}</div>
                {msg.proposal && ['ready', 'applied', 'undone'].includes(msg.proposalStatus ?? '') && <ProposalPreview proposal={msg.proposal} />}
                {msg.proposalStatus === 'applied' && msg.proposal && <button className="oa-button" type="button" disabled={!canUndoAssistantProposal(msg.proposal.id)} title={uiText('proposal.undoBlocked', 'Undo later edits first, then undo this proposal.')} onClick={() => undoProposal(msg)}>{uiText('proposal.undo', 'Undo entire proposal')}</button>}
                {msg.proposalStatus === 'undone' && <p role="status">{uiText('proposal.undone', 'The entire proposal was undone.')}</p>}
                {msg.proposalStatus === 'ready' && <div className="chat-proposal">
                  <strong>{uiText('chat.count', 'Proposed changes: {{count}}', { count: msg.proposedActions?.length ?? 0 })}</strong>
                  <ul>{msg.proposedActions?.map((action, index) => <li key={index}>{describeProposal(action)}</li>)}</ul>
                  <div className="chat-proposal-actions">
                    <button type="button" disabled={!msg.proposal || !!msg.proposal.errors.length} onClick={() => applyProposal(msg)}>{uiText("chat.apply", "Apply to estimate")}</button>
                    <button type="button" onClick={() => { if (msg.proposal) discardAssistantProposal(msg.proposal.id); updateChatMessage(activeDocId, msg.id, { proposalStatus: 'discarded', proposedActions: undefined, proposal: undefined }); }}>{uiText("chat.discard", "Discard")}</button>
                  </div>
                </div>}
                {msg.proposalStatus === 'stale' && <p className="chat-proposal-stale">{uiText("chat.stale", "The estimate has changed since this proposal. Send the request again.")}</p>}
                {msg.proposalStatus === 'discarded' && <p>{uiText("chat.discarded", "Proposal discarded.")}</p>}
                {msg.proposalStatus === 'failed' && <p className="chat-proposal-stale">{uiText("chat.failed", "The proposal was not fully applied. Review the messages and use Undo if needed.")}</p>}
              </div>
            )}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>
      {messages.length === 0 && (
        <div className="chat-chips">
          {[
            t('chat.chip1'),
            t('chat.chip2'),
            ...(aiAvailable ? [t('chat.chip3')] : []),
            ...(firstPostNr ? [aiAvailable
              ? uiText('chat.example', 'Add under {{parent}} a line: 12 m³ Concrete C30 at {{price}}', { parent: firstPostNr, price: formatWholeMoney(145) })
              : localAddLineExample(firstPostNr, formatWholeMoney(145))] : []),
          ].filter((s): s is string => !!s).map((s) => (
            <button key={s} className="chat-chip" onClick={() => { setInput(s); inputRef.current?.focus(); }}>
              {s}
            </button>
          ))}
        </div>
      )}
      {/* Before the first question: who gets it, together with the estimate; that line always stays. Without a model it is only a tip, which can be closed. */}
      {(own || (!accountAi && !modelTipClosed)) && <div className="chat-model-note">
        <span>{own ? ownModelPrivacy(own) : t(canConnectModel ? 'settings:aiModel.noModel' : 'settings:aiModel.desktopOnly')}
        {canConnectModel && <>{' '}<button type="button" onClick={() => requestPreferences('aiModel')}>{t('settings:aiModel.open')}</button></>}</span>
        {!own && <button type="button" className="chat-model-note-close" onClick={() => { localStore.setItem(MODEL_TIP_KEY, '1'); setModelTipClosed(true); }} title={t('close')} aria-label={t('close')}><span aria-hidden="true">✕</span></button>}
      </div>}
      <div className="chat-input-area">
        <textarea
          ref={inputRef}
          className="chat-input"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={pendingCount > 0 ? t('chat.placeholderPending', { count: pendingCount }) : t('chat.placeholder')}
          aria-label={t('chat.title')}
          rows={2}
        />
        <button
          className="chat-send"
          type="button"
          onClick={handleSend}
          disabled={!input.trim() || !activeDocId}
          title={t('ribbon:offerte.send')}
          aria-label={t('ribbon:offerte.send')}
        >
          <span aria-hidden="true">➤</span>
        </button>
      </div>
    </div>
  );
}
