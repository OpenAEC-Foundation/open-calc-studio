// The country of an estimate (issue #115). Choosing it proposes the price
// library, the currency and the two tax rows, and gives the country's markups as
// long as nobody changed them (countryMarkups.ts); each can still be changed on its
// own afterwards (the library in the library dialog, the currency in Project
// details, the rates in Hours & markups).
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { priceCountryOf } from '@/services/pricing/priceLibraries';
import { safeCurrency } from '@/utils/formatting';
import { askConfirm, whenAnswered } from '@/utils/confirmDialog';
import { countryName } from '@/utils/countries';
import type { CostItem } from '@/types/costModel';
import { planCountryMarkups, withMarkupsOf, type MarkupMirror } from './countryMarkups';
import { planCountryChange, projectCountryOf, type CountryChange } from './countryPlan';

export { planCountryChange, projectCountryOf, reducedRateUnavailable, withTaxDefaults, type CountryChange } from './countryPlan';

/**
 * Choose the country of the active estimate: one undo step that marks the
 * document modified. When currency or tax rates were changed by hand, `ask`
 * asks before replacing them; no keeps them and changes only country and library.
 * When a tax row has a caption the user wrote, `askCaptions` asks whether
 * the country's caption replaces it; no keeps it (#178). Markups nobody changed
 * follow the country without a question; no to the first one keeps them too.
 */
export function chooseProjectCountry(code: string, ask: typeof askConfirm = askConfirm, askCaptions: typeof askConfirm = ask): void {
  const state = useAppStore.getState();
  const language = i18next.language;
  const country = countryName(code.toUpperCase(), language);
  const change = planCountryChange(state.schedule, state.items, code, language);
  const replace = !change.replacesOwnValues
    || ask(uiText('countryReplaceConfirm', 'This estimate has its own currency or tax rates. Replace them with those of {{country}}?\n\nCancel keeps them; only the country changes.', { country }));
  whenAnswered(replace, (ok) => {
    const chosen = ok ? change : planCountryChange(state.schedule, state.items, code, language, true);
    if (chosen.ownCaptions.length === 0) { applyCountryChange(chosen, ok); return; }
    const captions = chosen.ownCaptions.map(caption => `"${caption.trim()}"`).join(', ');
    whenAnswered(askCaptions(uiText('countryCaptionConfirm', 'The tax rows have their own caption ({{captions}}). Replace it with the caption of {{country}}?\n\nCancel keeps your own caption.', { captions, country })),
      (okCaptions) => applyCountryChange(okCaptions ? planCountryChange(state.schedule, state.items, code, language, !ok, true) : chosen, ok));
  });
}

function applyCountryChange(change: CountryChange, changeMarkups: boolean): void {
  const state = useAppStore.getState();
  const { patch } = change;
  const before = state.schedule;
  const countryChanges = (projectCountryOf(before) ?? '') !== (patch.country ?? '');
  if (!countryChanges && patch.currency === undefined && patch.priceCountry === undefined && !change.items) return;

  // On Windows a closed <select> fires change on every arrow key or typed
  // letter: consecutive country choices with nothing in between are one undo
  // step, which keeps what was there before the first one.
  const top = state.undoStack[state.undoStack.length - 1];
  const merge = !!lastStep && top === lastStep.entry && state.items === lastStep.items
    && state.schedule === lastStep.schedule && state.activeDocumentId === lastStep.documentId;
  // Within one step the markups follow from those before the first choice: passing
  // through Germany (0 %) on the way back does not lose the percentages.
  const taxed = change.items ?? state.items;
  const source = merge ? withMarkupsOf(taxed, top.items) : taxed;
  const markups = changeMarkups && countryChanges && patch.country ? planCountryMarkups(source, patch.country) : null;
  const mirrorBefore: MarkupMirror = { uitvoeringskosten: before.uitvoeringskosten, algemeneKosten: before.algemeneKosten, winstRisico: before.winstRisico };
  // Back at the markups the step started with.
  const restored = !markups && countryChanges && merge && top.markups && changeMarkups && patch.country ? top.markups : null;
  const items = markups?.items ?? (restored ? source : change.items);
  const mirror = markups?.mirror ?? restored ?? {};
  if (merge) {
    // The step already holds country, currency and library from before the
    // first choice; add the fields this choice changes for the first time.
    if (patch.currency !== undefined && top.currency === undefined) top.currency = safeCurrency(before.currency);
    if (patch.priceCountry !== undefined && top.priceCountry === undefined) top.priceCountry = priceCountryOf(before);
    if (markups && !top.markups) top.markups = mirrorBefore;
  } else {
    state.pushHistory(state.items, uiText('countryChange', 'Country of the estimate'), undefined, {
      country: projectCountryOf(before) ?? '',
      ...(patch.currency !== undefined ? { currency: safeCurrency(before.currency) } : {}),
      ...(patch.priceCountry !== undefined ? { priceCountry: priceCountryOf(before) } : {}),
      ...(markups ? { markups: mirrorBefore } : {}),
    });
  }
  state.setSchedule({ ...patch, ...mirror });
  if (items) state.setItems(items);
  if (state.activeDocumentId) state.updateDocument(state.activeDocumentId, { isModified: true });
  // New estimates start with the country chosen last (issue #115).
  if (state.settings?.lastCountry !== (patch.country ?? '')) state.updateSettings({ lastCountry: patch.country ?? '' });
  const after = useAppStore.getState();
  lastStep = { entry: after.undoStack[after.undoStack.length - 1], items: after.items, schedule: after.schedule, documentId: after.activeDocumentId };
}

/** The undo step of the last country choice, to merge the next one into. */
let lastStep: { entry: object; items: CostItem[]; schedule: unknown; documentId: string } | null = null;
