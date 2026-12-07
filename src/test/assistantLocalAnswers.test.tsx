import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import i18next from 'i18next';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { useAppStore } from '@/state/appStore';
import { createDefaultItems } from '@/data/defaultBudget';
import { changeLanguage } from '@/i18n/config';
import { localStore } from '@/utils/browserStorage';
import { uiText } from '@/i18n/uiText';
import { classifyLocalQuestion, localAnswer, localAddLineExample, type LocalAnswerContext } from '@/services/assistant/localAnswer';

/**
 * De assistent zonder AI-dienst: elke voorbeeldknop krijgt zijn eigen antwoord,
 * de specifiekere vraag gaat voor op "totaal"/"hoofdstuk", en m² wordt in elke
 * schrijfwijze herkend.
 */

const ctx: LocalAnswerContext = {
  chapters: [
    { code: '21', description: 'Foundations', total: 3000 },
    { code: '22', description: 'Walls', total: 7000 },
  ],
  bvo: 100,
  hours: 12,
  formatMoney: (value: number) => `€${Math.round(value)}`,
};

describe('local answers (no AI service)', () => {
  it.each(['en', 'nl'])('each suggestion button gets its own answer (%s)', async (lang) => {
    await changeLanguage(lang);
    expect(classifyLocalQuestion(i18next.t('chat.chip1'))).toBe('mostExpensive');
    expect(classifyLocalQuestion(i18next.t('chat.chip2'))).toBe('hours');
    expect(localAnswer(i18next.t('chat.chip1'), ctx)).toBe(i18next.t('chat.localTop', { list: '1. 22 Walls: €7000 (70%)\n2. 21 Foundations: €3000 (30%)' }));
    expect(localAnswer(i18next.t('chat.chip2'), ctx)).toBe(i18next.t('chat.localHours', { hours: '12' }));
  });

  it('a suggestion button works in a language without its own keyword list', async () => {
    await changeLanguage('de');
    expect(classifyLocalQuestion(i18next.t('chat.chip1'))).toBe('mostExpensive');
    expect(classifyLocalQuestion(i18next.t('chat.chip2'))).toBe('hours');
    // de voorbeeldvraag uit de uitleg zelf ("… je m²?") wordt ook begrepen
    expect(classifyLocalQuestion('Wie viel kostet es je m²?')).toBe('perArea');
  });

  it.each([
    // Engels
    ['What is the most expensive chapter?', 'mostExpensive'],
    ['What are the most expensive chapters?', 'mostExpensive'],
    ['Which chapter is the largest?', 'mostExpensive'],
    ['How many hours are there in total?', 'hours'],
    ['What is the total?', 'total'],
    ['What are the total costs?', 'total'],
    ['Show the chapters', 'chapters'],
    ['What does it cost per m²?', 'perArea'],
    ['What is the total price per m2?', 'perArea'],
    // Nederlands
    ['Wat is het duurste hoofdstuk?', 'mostExpensive'],
    ['Wat zijn de duurste hoofdstukken?', 'mostExpensive'],
    ['Hoeveel uren zitten er in totaal in?', 'hours'],
    ['Hoeveel uur zit erin?', 'hours'],
    ['Wat is het totaal?', 'total'],
    ['Wat zijn de kosten?', 'total'],
    ['Geef een overzicht van de hoofdstukken', 'chapters'],
    ['Wat kost het per m²?', 'perArea'],
    ['Wat zijn de totale kosten per vierkante meter?', 'perArea'],
  ])('"%s" → %s (the specific question wins over total/chapters)', (question, expected) => {
    expect(classifyLocalQuestion(question)).toBe(expected);
  });

  it.each([
    'How much per m²?', 'How much per m2?', 'How much per M²?', 'cost per m^2', 'price per sq m',
    'What is it per square metre?', 'What is it per square meter?',
    'Wat kost het per m²?', 'Hoeveel per m2?', 'Prijs per vierkante meter?', 'Kosten per vierkante meters', 'Kosten per BVO',
  ])('recognises the m² spelling "%s"', async (question) => {
    await changeLanguage('en');
    expect(classifyLocalQuestion(question)).toBe('perArea');
    expect(localAnswer(question, ctx)).toBe(i18next.t('chat.localBvo', { bvo: 100, value: '€100' }));
    expect(localAnswer(question, { ...ctx, bvo: undefined })).toBe(i18next.t('chat.localNoBvo'));
  });

  it.each(['en', 'nl'])('the help message lists working questions and no API key (%s)', async (lang) => {
    await changeLanguage(lang);
    const help = localAnswer('hello', ctx);
    expect(help).toContain(i18next.t('chat.chip1'));
    expect(help).toContain(i18next.t('chat.chip2'));
    expect(help).toContain('m²');
    expect(help).not.toMatch(/api|anthropic/i);
    // de voorbeeldregel in de uitleg wordt door de lokale grammatica begrepen
    const example = localAddLineExample('21.01', '€145');
    expect(example).toBeTruthy();
    expect(help).toContain(example!);
  });

  it('offers the add-line example only where the local grammar understands it', async () => {
    await changeLanguage('de');
    expect(localAddLineExample('21.01', '€145')).toBeNull();
    expect(localAnswer('hallo', ctx)).not.toContain('21.01');
  });
});

describe('chat panel suggestions without an AI service', () => {
  const initial = useAppStore.getState();
  let root: Root, node: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStore.removeItem('ocs-anthropic-key');
    useAppStore.setState({ ...initial, chats: {}, accountsUser: null }, true);
    const state = useAppStore.getState(); state.addDocument({ id: 'chat-local', items: createDefaultItems() });
    const chapter = state.addChapter(null); state.addItem(chapter);
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  const chips = () => [...node.querySelectorAll<HTMLButtonElement>('.chat-chip')];

  it.each(['en', 'nl'])('every suggestion leads to its own answer (%s)', async (lang) => {
    await changeLanguage(lang);
    await act(async () => root.render(<ChatPanel embedded />));
    const labels = chips().map(chip => chip.textContent);
    // "+10%" needs an AI service and is not offered locally
    expect(labels).not.toContain(i18next.t('chat.chip3'));
    expect(labels.slice(0, 2)).toEqual([i18next.t('chat.chip1'), i18next.t('chat.chip2')]);
    expect(labels).toHaveLength(3); // plus the add-line example

    const expected = [
      i18next.t('chat.localTop', { list: '' }).trim(),
      i18next.t('chat.localHours', { hours: 'X' }).split('X')[0].replace(/\*+$/, '').trim(),
      uiText('chat.localProposal', 'I propose one estimate line. Check the details, then click Apply.'),
    ];
    for (let index = 0; index < 3; index++) {
      if (index > 0) await act(async () => useAppStore.getState().clearChat('chat-local'));
      await act(async () => chips()[index].click());
      await act(async () => node.querySelector<HTMLButtonElement>('.chat-send')!.click());
      await vi.waitFor(() => expect(node.querySelector('.chat-assistant .chat-bubble')?.textContent).toContain(expected[index]));
    }
  });

  it('hides suggestions the local assistant cannot answer in another language', async () => {
    await changeLanguage('de');
    await act(async () => root.render(<ChatPanel embedded />));
    expect(chips().map(chip => chip.textContent)).toEqual([i18next.t('chat.chip1'), i18next.t('chat.chip2')]);
  });
});
