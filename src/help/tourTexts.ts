/**
 * The words of the tour, per step id of `tour.ts`. Like the help topics they
 * exist in English and Dutch; another UI language shows the English text.
 * `{name}` is filled with the label the app shows (see `tourLabels`), `**bold**`
 * and `` `code` `` work as in the help topics. Name things as the app shows
 * them and check each sentence against the running app.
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
    title: 'A quick tour',
    text: 'In about a minute you see where everything is: the ribbon at the top, the views on the left and the estimate in the middle. Nothing in your estimate changes. Continue with **{next}**, or stop with `Esc`.',
  },
  sample: {
    title: '',
    text: 'No estimate was open, so the sample estimate has been opened to show you around.',
  },
  quick: {
    title: 'Save and undo',
    text: 'These small buttons are always within reach: **{save}**, **{undo}**, **{redo}** and **{preferences}**.',
  },
  file: {
    title: 'The {file} menu',
    text: 'Open, save, import, export and print are under **{file}**. The help pages are there too.',
  },
  tabs: {
    title: 'The ribbon',
    text: 'The buttons are grouped in tabs. Most work happens on **{home}**; the other tabs belong to reports, spreadsheets, 3D models, PDF drawings and IFC.',
  },
  rows: {
    title: 'Adding rows',
    text: 'An estimate has three levels. A **{chapter}** groups the work, an **{item}** is what you price, and a **{line}** is the calculation below it. You add all three here.',
  },
  grid: {
    title: 'The estimate',
    text: 'Every row is a chapter, an item or a line. Click a cell and type; `Enter` confirms and `Tab` goes to the next cell. Right-click a row for more actions.',
  },
  total: {
    title: 'The total',
    text: 'The bottom row shows the total of the estimate. Click the arrow in front of it to see how it is built up from direct costs, markups and VAT.',
  },
  nav: {
    title: 'Other views',
    text: 'Switch here between the estimate, **{hours}** for labour rates, markups and VAT, **{report}** for printing, and the drawings and models you take quantities from.',
  },
  help: {
    title: 'Help is always near',
    text: 'Press `F1` or click **{help}** for help on the screen you are in. There you can search the help pages and find any button by its name.',
  },
};

const nl: TourTexts = {
  intro: {
    title: 'Een korte rondleiding',
    text: 'In ongeveer een minuut zie je waar alles staat: het lint bovenaan, de weergaven links en de begroting in het midden. Er verandert niets aan je begroting. Ga verder met **{next}**, of stop met `Esc`.',
  },
  sample: {
    title: '',
    text: 'Er stond geen begroting open; daarom is de voorbeeldbegroting geopend om je rond te leiden.',
  },
  quick: {
    title: 'Opslaan en ongedaan maken',
    text: 'Deze kleine knoppen heb je altijd bij de hand: **{save}**, **{undo}**, **{redo}** en **{preferences}**.',
  },
  file: {
    title: 'Het menu {file}',
    text: 'Openen, opslaan, importeren, exporteren en afdrukken staan onder **{file}**. Daar staan ook de hulppagina\'s.',
  },
  tabs: {
    title: 'Het lint',
    text: 'De knoppen zijn gegroepeerd in tabbladen. Het meeste werk doe je op **{home}**; de andere tabbladen horen bij rapporten, rekenbladen, 3D-modellen, PDF-tekeningen en IFC.',
  },
  rows: {
    title: 'Regels toevoegen',
    text: 'Een begroting heeft drie niveaus. Een **{chapter}** groepeert het werk, een **{item}** is wat je begroot, en een **{line}** is de berekening daaronder. Je voegt ze hier alle drie toe.',
  },
  grid: {
    title: 'De begroting',
    text: 'Elke rij is een hoofdstuk, een post of een regel. Klik op een cel en typ; `Enter` bevestigt en `Tab` gaat naar de volgende cel. Klik met de rechtermuisknop op een rij voor meer mogelijkheden.',
  },
  total: {
    title: 'Het totaal',
    text: 'De onderste rij toont het totaal van de begroting. Klik op het pijltje ervoor om te zien hoe het is opgebouwd uit directe kosten, opslagen en btw.',
  },
  nav: {
    title: 'Andere weergaven',
    text: 'Wissel hier tussen de begroting, **{hours}** voor uurtarieven, opslagen en btw, **{report}** om af te drukken, en de tekeningen en modellen waaruit je hoeveelheden haalt.',
  },
  help: {
    title: 'Hulp is altijd dichtbij',
    text: 'Druk op `F1` of klik op **{help}** voor hulp bij het scherm waar je bent. Daar kun je in de hulppagina\'s zoeken en elke knop op naam terugvinden.',
  },
};

const TEXTS: Record<string, TourTexts> = { en, nl };

/** Languages that have their own tour text. */
export const TOUR_LANGUAGES = Object.keys(TEXTS);

/** The tour texts for a UI language; English when the language has none. */
export function tourTexts(language: string): TourTexts {
  return TEXTS[language.split('-')[0]] ?? en;
}
