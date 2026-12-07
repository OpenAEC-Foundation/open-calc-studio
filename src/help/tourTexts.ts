/**
 * The words of the tour, per step id of `tour.ts`. Like the help topics they
 * exist in English and Dutch; another UI language shows the English text.
 * `{name}` is filled with the label the app shows (see `tourLabels`), `**bold**`
 * and `` `code` `` work as in the help topics. Name things as the app shows
 * them and check each sentence against the running app.
 *
 * Each card says what the part is for and one thing worth knowing about it,
 * in the order of the work: build the estimate, set rates and markups, print.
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
    title: 'A tour in two minutes',
    text: 'Open Calc Studio is for pricing building work. You build an estimate row by row, add your hourly rates and markups, and print it as a report. This tour shows those three steps and where everything is. Nothing in your estimate changes. Continue with **{next}**, or stop with `Esc`.',
  },
  sample: {
    title: '',
    text: 'No estimate was open, so the sample estimate has been opened to show you around.',
  },
  file: {
    title: 'The {file} menu',
    text: 'Everything about the file as a whole is under **{file}**: new, open, save, import from other programs, export and print. The preferences and the help pages are there too.',
  },
  tabs: {
    title: 'The ribbon',
    text: 'The buttons are grouped in tabs. **{home}** holds what you use most while estimating. Each other tab belongs to one kind of work: reports, spreadsheets, 3D models, PDF drawings and IFC.',
  },
  rows: {
    title: 'Three kinds of rows',
    text: 'An estimate has three levels. A **{chapter}** groups the work, for example "Foundations". An **{item}** is one part of the work, for example "Concrete floor". A **{line}** is one resource below it: material, labour or a subcontractor. Click a row in the estimate first; the new row lands next to or inside it.',
  },
  grid: {
    title: 'The estimate',
    text: 'Click a cell and type; `Enter` confirms and `Tab` goes to the next cell. On a line you fill in a quantity, a unit and a price. The amount of an item is the sum of its lines and a chapter adds up its items, so you never total by hand. Right-click a row for more actions.',
  },
  total: {
    title: 'The total',
    text: 'The bottom row is the total of the whole estimate. Click the arrow in front of it to see how it is built up: direct costs, markups, rounding and VAT.',
  },
  nav: {
    title: 'Other views',
    text: 'The estimate is one of several views. Go here to **{hours}** for rates and markups, to **{report}** for printing, and to the drawings and models you take quantities from.',
  },
  hours: {
    title: 'Hours and rates',
    text: 'This is the view **{hours}**. **{hoursOverview}** adds up the labour hours of all calculation lines, per rate group. Type an hourly rate here and the labour cost of every line in that group is calculated again.',
  },
  markups: {
    title: 'From costs to price',
    text: 'The table **{markups}** builds the price from the direct costs: overheads, risk, profit, rounding and VAT. Type a percentage in the column **%** and press `Enter`. Every total follows at once, in the estimate and in the reports too.',
  },
  reports: {
    title: 'Reports',
    text: 'On the tab **{reportsTab}** you choose the kind of report, for example the contract sum for your client or a description of the work without amounts. Set the paper size here, then use **{print}** or **{pdfExport}**.',
  },
  preview: {
    title: 'The report on screen',
    text: 'This is the report as it will be printed. It follows every change in the estimate, so you never have to make it again. **{report}** in the list on the left brings you back here.',
  },
  quick: {
    title: 'Save and undo',
    text: 'These small buttons are always within reach: **{save}**, **{undo}**, **{redo}** and **{preferences}**. Made a mistake? `Ctrl+Z` takes back every change, one step at a time.',
  },
  help: {
    title: 'Help is always near',
    text: 'Press `F1` or click **{help}** for help on the screen you are in. There you can search the help pages, find any button by its name and take this tour again.',
  },
};

const nl: TourTexts = {
  intro: {
    title: 'Rondleiding in twee minuten',
    text: 'Met Open Calc Studio begroot je bouwwerk. Je bouwt een begroting regel voor regel op, zet er je uurtarieven en opslagen bij en drukt hem af als rapport. Deze rondleiding laat die drie stappen zien, en waar alles staat. Er verandert niets aan je begroting. Ga verder met **{next}**, of stop met `Esc`.',
  },
  sample: {
    title: '',
    text: 'Er stond geen begroting open; daarom is de voorbeeldbegroting geopend om je rond te leiden.',
  },
  file: {
    title: 'Het menu {file}',
    text: 'Alles wat over het hele bestand gaat staat onder **{file}**: nieuw, openen, opslaan, importeren uit andere programma\'s, exporteren en afdrukken. Ook de voorkeuren en de hulppagina\'s staan daar.',
  },
  tabs: {
    title: 'Het lint',
    text: 'De knoppen zijn gegroepeerd in tabbladen. Op **{home}** staat wat je tijdens het begroten het meest gebruikt. Elk ander tabblad hoort bij één soort werk: rapporten, rekenbladen, 3D-modellen, PDF-tekeningen en IFC.',
  },
  rows: {
    title: 'Drie soorten regels',
    text: 'Een begroting heeft drie niveaus. Een **{chapter}** groepeert het werk, bijvoorbeeld "Fundering". Een **{item}** is één onderdeel van het werk, bijvoorbeeld "Betonvloer". Een **{line}** is één middel daaronder: materiaal, arbeid of een onderaannemer. Klik eerst op een rij in de begroting; de nieuwe rij komt ernaast of erin.',
  },
  grid: {
    title: 'De begroting',
    text: 'Klik op een cel en typ; `Enter` bevestigt en `Tab` gaat naar de volgende cel. Op een regel vul je een hoeveelheid, een eenheid en een prijs in. Het bedrag van een post is de som van zijn regels en een hoofdstuk telt zijn posten op; je hoeft dus nooit zelf op te tellen. Klik met de rechtermuisknop op een rij voor meer mogelijkheden.',
  },
  total: {
    title: 'Het totaal',
    text: 'De onderste rij is het totaal van de hele begroting. Klik op het pijltje ervoor om te zien hoe het is opgebouwd: directe kosten, opslagen, afronding en btw.',
  },
  nav: {
    title: 'Andere weergaven',
    text: 'De begroting is één van de weergaven. Ga hier naar **{hours}** voor tarieven en opslagen, naar **{report}** om af te drukken, en naar de tekeningen en modellen waaruit je hoeveelheden haalt.',
  },
  hours: {
    title: 'Uren en tarieven',
    text: 'Dit is de weergave **{hours}**. **{hoursOverview}** telt de arbeidsuren van alle rekenregels op, per tariefgroep. Typ hier een uurtarief en het loon van elke regel in die groep wordt opnieuw berekend.',
  },
  markups: {
    title: 'Van kosten naar prijs',
    text: 'De tabel **{markups}** bouwt vanuit de directe kosten de prijs op: algemene kosten, risico, winst, afronding en btw. Typ een percentage in de kolom **%** en druk op `Enter`. Alle totalen rekenen direct mee, ook in de begroting en in de rapporten.',
  },
  reports: {
    title: 'Rapporten',
    text: 'Op het tabblad **{reportsTab}** kies je het soort rapport, bijvoorbeeld de aanneemsom voor je opdrachtgever of een werkomschrijving zonder bedragen. Stel hier het papierformaat in en gebruik dan **{print}** of **{pdfExport}**.',
  },
  preview: {
    title: 'Het rapport op het scherm',
    text: 'Dit is het rapport zoals het wordt afgedrukt. Het volgt elke wijziging in de begroting; je hoeft het dus nooit opnieuw te maken. Met **{report}** in de lijst links kom je hier terug.',
  },
  quick: {
    title: 'Opslaan en ongedaan maken',
    text: 'Deze kleine knoppen heb je altijd bij de hand: **{save}**, **{undo}**, **{redo}** en **{preferences}**. Foutje gemaakt? `Ctrl+Z` draait elke wijziging terug, stap voor stap.',
  },
  help: {
    title: 'Hulp is altijd dichtbij',
    text: 'Druk op `F1` of klik op **{help}** voor hulp bij het scherm waar je bent. Daar kun je in de hulppagina\'s zoeken, elke knop op naam terugvinden en deze rondleiding opnieuw doen.',
  },
};

const TEXTS: Record<string, TourTexts> = { en, nl };

/** Languages that have their own tour text. */
export const TOUR_LANGUAGES = Object.keys(TEXTS);

/** The tour texts for a UI language; English when the language has none. */
export function tourTexts(language: string): TourTexts {
  return TEXTS[language.split('-')[0]] ?? en;
}
