/**
 * The words of the exercises, per exercise id and step id of `tutorialSteps.ts`.
 * Like the help topics they exist in English and Dutch; another UI language
 * shows the English text. `{name}` is filled with the label the app shows (see
 * `tutorialLabels`) and `{exName}` with an example word of the same exercise;
 * `**bold**`, `*italic*` and `` `code` `` work as in the help topics. An empty
 * line starts a new paragraph. Name things as the app shows them and check
 * each sentence against the running app.
 *
 * An exercise, not a tour: each card gives one task, says in a few words why,
 * and names an example to type. What the app checks is in `tutorialSteps.ts`.
 */
export interface TutorialStepText {
  title: string;
  /** The task. */
  text: string;
  /** Shown once the app sees the result in the estimate. */
  done?: string;
}

export interface TutorialText {
  /** Name of the exercise in the help. */
  title: string;
  /** One line under the name: what you will have done. */
  summary: string;
  steps: Record<string, TutorialStepText>;
  /** Example words: what the cards suggest to type and what "Show me" fills in. */
  examples: Record<string, string>;
}

const en: Record<string, TutorialText> = {
  'first-estimate': {
    title: 'Your first estimate',
    summary: 'Project data, a chapter, an estimate item and a calculation line with a quantity and a price.',
    examples: {
      project: 'Extension 6 × 4 m', client: 'Jansen family',
      chapter: 'Floor', item: 'Concrete floor', line: 'Concrete',
      quantity: '3.6', price: '120',
    },
    steps: {
      project: {
        title: 'Project data',
        text: 'Click **{projectData}** on the tab **{home}** and fill in **{projectName}** and **{client}**, for example *{exProject}* and *{exClient}*.\n\nCountry, currency and the other fields can stay as they are. You change them in this same window.',
        done: 'The project name and the client are filled in. **{next}** closes the window.',
      },
      chapter: {
        title: 'A chapter',
        text: 'An estimate is built from chapters. Click **{chapter}**. Then click its description and type a name, for example *{exChapter}*.',
        done: 'The chapter is in the estimate.',
      },
      item: {
        title: 'An estimate item',
        text: 'A chapter holds the items of work. Click the row of the chapter and then **{item}**. Give the item a description, for example *{exItem}*.',
        done: 'The item is in the chapter.',
      },
      line: {
        title: 'A calculation line',
        text: 'What an item costs is in its calculation lines. Click the item and then **{line}**, or press `Ctrl+Enter`. Type a description, for example *{exLine}*.',
        done: 'The calculation line is under the item.',
      },
      values: {
        title: 'Quantity, unit and price',
        text: 'On the calculation line, type the quantity under **{quantity}**, for example `{exQuantity}`. Choose `m³` under **{unit}** and type `{exPrice}` under **{price}**. `Tab` takes you to the next cell.',
        done: 'The line has a quantity and a price, and so an amount.',
      },
      total: {
        title: 'The total',
        text: 'The amount of the line counts up into the item and the chapter. The total at the bottom also holds the usual markups; the arrow in front of it shows how it is built up.\n\nYou save a real estimate with `Ctrl+S`. This practice estimate stays open. Close it when you are done with it.',
      },
    },
  },
};

const nl: Record<string, TutorialText> = {
  'first-estimate': {
    title: 'Je eerste begroting',
    summary: 'Projectgegevens, een hoofdstuk, een begrotingspost en een rekenregel met aantal en prijs.',
    examples: {
      project: 'Aanbouw 6 × 4 m', client: 'Familie Jansen',
      chapter: 'Vloer', item: 'Betonvloer', line: 'Betonmortel',
      quantity: '3,6', price: '120',
    },
    steps: {
      project: {
        title: 'Projectgegevens',
        text: 'Klik op het tabblad **{home}** op **{projectData}** en vul **{projectName}** en **{client}** in, bijvoorbeeld *{exProject}* en *{exClient}*.\n\nLand, valuta en de andere velden kunnen blijven staan. Die pas je in ditzelfde venster aan.',
        done: 'De projectnaam en de opdrachtgever zijn ingevuld. **{next}** sluit het venster.',
      },
      chapter: {
        title: 'Een hoofdstuk',
        text: 'Een begroting bestaat uit hoofdstukken. Klik op **{chapter}**. Klik daarna op de omschrijving en typ een naam, bijvoorbeeld *{exChapter}*.',
        done: 'Het hoofdstuk staat in de begroting.',
      },
      item: {
        title: 'Een begrotingspost',
        text: 'In een hoofdstuk staan de posten: de onderdelen van het werk. Klik op de regel van het hoofdstuk en dan op **{item}**. Geef de post een omschrijving, bijvoorbeeld *{exItem}*.',
        done: 'De post staat in het hoofdstuk.',
      },
      line: {
        title: 'Een rekenregel',
        text: 'Wat een post kost, staat in zijn rekenregels. Klik op de post en dan op **{line}**, of druk op `Ctrl+Enter`. Typ een omschrijving, bijvoorbeeld *{exLine}*.',
        done: 'De rekenregel staat onder de post.',
      },
      values: {
        title: 'Aantal, eenheid en prijs',
        text: 'Typ op de rekenregel bij **{quantity}** de hoeveelheid, bijvoorbeeld `{exQuantity}`. Kies bij **{unit}** `m³` en typ bij **{price}** `{exPrice}`. Met `Tab` ga je naar de volgende cel.',
        done: 'De regel heeft een aantal en een prijs, en dus een bedrag.',
      },
      total: {
        title: 'Het totaal',
        text: 'Het bedrag van de regel telt door in de post en het hoofdstuk. In het totaal onderaan zitten ook de gebruikelijke opslagen; het pijltje ervoor laat zien hoe het is opgebouwd.\n\nEen echte begroting sla je op met `Ctrl+S`. Deze oefenbegroting blijft open. Sluit hem als je ermee klaar bent.',
      },
    },
  },
};

const TEXTS: Record<string, Record<string, TutorialText>> = { en, nl };

/** Languages that have their own exercise texts. */
export const TUTORIAL_LANGUAGES = Object.keys(TEXTS);

/** The texts of an exercise for a UI language; English when the language has none. */
export function tutorialText(id: string, language: string): TutorialText | undefined {
  return (TEXTS[language.split('-')[0]] ?? en)[id] ?? en[id];
}
