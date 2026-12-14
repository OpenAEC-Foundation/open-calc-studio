/**
 * The words of the tour, per step id of `tour.ts`. Like the help topics they
 * exist in English and Dutch; another UI language shows the English text.
 * `{name}` is filled with the label the app shows (see `tourLabels`), `**bold**`
 * and `` `code` `` work as in the help topics. Name things as the app shows
 * them and check each sentence against the running app.
 *
 * A tour, not a lesson: each card says what the part is and what you do
 * there, in one or two short sentences. How estimating works belongs in the
 * help topics (and in a tutorial where you do it yourself), not here.
 */
export interface TourText {
  title: string;
  text: string;
}

export type TourTexts = Record<string, TourText> & {
  /** Added to the first card when the tour opened the sample estimate itself. */
  sample: TourText;
};

const en: TourTexts = {
  intro: {
    title: 'A short tour',
    text: 'A walk along the screen in about a minute, so you know where everything is. Nothing in your estimate changes. Continue with **{next}**, or stop with `Esc`.',
  },
  sample: {
    title: '',
    text: 'No estimate was open, so the sample estimate has been opened to show you around.',
  },
  tabs: {
    title: 'The ribbon',
    text: 'On the left is **{file}**: open, save, import and print. Next to it are the tabs with buttons. You use **{home}** the most.',
  },
  rows: {
    title: 'Adding rows',
    text: 'Here you add rows to the estimate: a **{chapter}**, an **{item}** or a **{line}**.',
  },
  grid: {
    title: 'The estimate',
    text: 'This is your estimate. Click a cell and type. Right-click a row for more.',
  },
  total: {
    title: 'The total',
    text: 'The total is at the bottom. The arrow in front of it shows how it is built up.',
  },
  nav: {
    title: 'The views',
    text: 'Switch here between the estimate, **{hours}**, **{report}**, and your drawings and models.',
  },
  hours: {
    title: '{hours}',
    text: 'Here you set the hourly rates, the markups and VAT that turn costs into a price.',
  },
  reports: {
    title: 'Reports',
    text: 'On the tab **{reportsTab}** you pick a report and print it or save it as a PDF.',
  },
  help: {
    title: 'Help',
    text: 'Press `F1` or click **{help}** for help on the screen you are in. You can take this tour again there.',
  },
};

const nl: TourTexts = {
  intro: {
    title: 'Een korte rondleiding',
    text: 'Een rondje langs het scherm in ongeveer een minuut, zodat je weet waar alles staat. Er verandert niets aan je begroting. Ga verder met **{next}**, of stop met `Esc`.',
  },
  sample: {
    title: '',
    text: 'Er stond geen begroting open; daarom is de voorbeeldbegroting geopend om je rond te leiden.',
  },
  tabs: {
    title: 'Het lint',
    text: 'Links staat **{file}**: openen, opslaan, importeren en afdrukken. Daarnaast staan de tabbladen met knoppen. **{home}** gebruik je het meest.',
  },
  rows: {
    title: 'Regels toevoegen',
    text: 'Hier voeg je regels toe aan de begroting: een **{chapter}**, een **{item}** of een **{line}**.',
  },
  grid: {
    title: 'De begroting',
    text: 'Dit is je begroting. Klik op een cel en typ. Klik met de rechtermuisknop op een rij voor meer.',
  },
  total: {
    title: 'Het totaal',
    text: 'Onderaan staat het totaal. Het pijltje ervoor laat zien hoe het is opgebouwd.',
  },
  nav: {
    title: 'De weergaven',
    text: 'Wissel hier tussen de begroting, **{hours}**, **{report}** en je tekeningen en modellen.',
  },
  hours: {
    title: '{hours}',
    text: 'Hier stel je de uurtarieven, de opslagen en de btw in die van kosten een prijs maken.',
  },
  reports: {
    title: 'Rapporten',
    text: 'Op het tabblad **{reportsTab}** kies je een rapport en druk je het af of sla je het op als PDF.',
  },
  help: {
    title: 'Hulp',
    text: 'Druk op `F1` of klik op **{help}** voor hulp bij het scherm waar je bent. Daar kun je deze rondleiding ook opnieuw doen.',
  },
};

const TEXTS: Record<string, TourTexts> = { en, nl };

/** Languages that have their own tour text. */
export const TOUR_LANGUAGES = Object.keys(TEXTS);

/** The tour texts for a UI language; English when the language has none. */
export function tourTexts(language: string): TourTexts {
  return TEXTS[language.split('-')[0]] ?? en;
}
