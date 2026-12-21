/**
 * The words of the exercises, per exercise id and step id of `tutorialSteps.ts`.
 * Like the help topics they exist in English and Dutch; another UI language
 * shows the English text. `{name}` is filled with the label the app shows (see
 * `tutorialLabels`) and `{exName}` with a word or number of the job, written as
 * code (`` `{exChapter}` ``) so what you must type stands out on the card;
 * `**bold**`, `*italic*` and `` `code` `` work as in the help topics. An empty
 * line starts a new paragraph. Name things as the app shows them and check
 * each sentence against the running app.
 *
 * An exercise, not a tour: a card has one short sentence that says why, and
 * then the things to do as points, one action each. The card ticks a point
 * off when the app sees it done, and the Next button shows the first open
 * point as its hint, so write a point as the thing to do. The exercise is one
 * small job and the points say exactly what to type: no "for example",
 * because the app checks for these words and numbers (see `tutorialSteps.ts`)
 * and nobody should have to guess what it wants. The story of the job is on
 * the first card, so the cards after it stay short.
 */
export interface TutorialStepText {
  title: string;
  /** One or two sentences: why this step. A card to read has only this. */
  text: string;
  /** The points of the step, per task id of `tutorialSteps.ts`. */
  tasks?: Record<string, string>;
  /** Shown once all points are ticked off, only when it adds something (what Next does, what the line works out as). */
  done?: string;
}

export interface TutorialText {
  /** Name of the exercise in the help. */
  title: string;
  /** One line under the name: what you will have done. */
  summary: string;
  steps: Record<string, TutorialStepText>;
  /** The words and numbers of the job: what the cards ask for, what the app checks and what "Show me" fills in. */
  examples: Record<string, string>;
}

const en: Record<string, TutorialText> = {
  'first-estimate': {
    title: 'Your first estimate',
    summary: 'Mrs Jansen wants an extension, but money is tight. You price its concrete floor: project data, a chapter, an estimate item and a calculation line.',
    examples: {
      project: 'Jansen extension', client: 'Mrs Jansen',
      chapter: 'Floor', item: 'Concrete floor', line: 'Concrete',
      area: '24', quantity: '3.6', price: '120',
    },
    steps: {
      intro: {
        title: 'An extension for Mrs Jansen',
        text: 'Mrs Jansen calls. Her kitchen is too small now that the grandchildren come for dinner every Sunday. She wants an extension of 6 by 4 metres, but money is tight. Will it fit her budget?\n\nYou work that out, starting with the floor. Stuck? **{show}** does the step for you.',
      },
      project: {
        title: 'Project data',
        text: 'Every estimate starts with whom it is for.',
        tasks: {
          open: 'Click **{projectData}** on the tab **{home}**.',
          name: 'Type `{exProject}` under **{projectName}**.',
          client: 'Type `{exClient}` under **{client}**.',
        },
        done: 'Country and currency are in this window too, for later. **{next}** closes it.',
      },
      chapter: {
        title: 'A chapter',
        text: 'An extension starts with its floor.',
        tasks: {
          add: 'Click **{chapter}**.',
          name: 'Type `{exChapter}` as its description.',
        },
      },
      item: {
        title: 'An estimate item',
        text: 'The chapter gets an item for the concrete floor of 6 × 4 m.',
        tasks: {
          select: 'Click the chapter `{exChapter}`.',
          add: 'Click **{item}**; the item goes into that chapter.',
          name: 'Type `{exItem}` as its description.',
          quantity: 'Type `{exArea}` under **{quantity}**.',
          unit: 'Choose `m²` under **{unit}**.',
        },
      },
      line: {
        title: 'A calculation line',
        text: 'What an item costs is in its calculation lines.',
        tasks: {
          select: 'Click the item `{exItem}`.',
          add: 'Click **{line}**.',
          name: 'Type `{exLine}` as its description.',
        },
      },
      values: {
        title: 'Quantity, unit and price',
        text: 'The floor is 15 cm thick: 24 × 0.15 = 3.6 m³ of concrete, at 120 per m³.',
        tasks: {
          line: 'The calculation line is gone. **{show}** puts it back.',
          type: 'Choose `{material}` under **{costType}**.',
          quantity: 'Type `{exQuantity}` under **{quantity}**.',
          unit: 'Choose `m³` under **{unit}**.',
          price: 'Type `{exPrice}` under **{price}**.',
        },
        done: '3.6 × 120 = 432.',
      },
      total: {
        title: 'The total',
        text: 'The concrete costs 432: the first figure for Mrs Jansen. It counts up into the item, the chapter and the total at the bottom, which also holds the markups.\n\nYou save a real estimate with `Ctrl+S`. You can close this practice estimate.',
      },
    },
  },
};

const nl: Record<string, TutorialText> = {
  'first-estimate': {
    title: 'Je eerste begroting',
    summary: 'Mevrouw Jansen wil een aanbouw, maar haar budget is krap. Je begroot de betonvloer: projectgegevens, een hoofdstuk, een begrotingspost en een rekenregel.',
    examples: {
      project: 'Aanbouw Jansen', client: 'Mevrouw Jansen',
      chapter: 'Vloer', item: 'Betonvloer', line: 'Betonmortel',
      area: '24', quantity: '3,6', price: '120',
    },
    steps: {
      intro: {
        title: 'Een aanbouw voor mevrouw Jansen',
        text: 'Mevrouw Jansen belt. Haar keuken is te klein nu de kleinkinderen elke zondag komen eten. Ze wil een aanbouw van 6 bij 4 meter, maar haar budget is krap. Past het?\n\nDat reken jij uit, te beginnen bij de vloer. Kom je er niet uit? **{show}** doet de stap voor je.',
      },
      project: {
        title: 'Projectgegevens',
        text: 'Elke begroting begint met voor wie hij is.',
        tasks: {
          open: 'Klik op het tabblad **{home}** op **{projectData}**.',
          name: 'Typ `{exProject}` bij **{projectName}**.',
          client: 'Typ `{exClient}` bij **{client}**.',
        },
        done: 'Land en valuta staan ook in dit venster, voor later. **{next}** sluit het.',
      },
      chapter: {
        title: 'Een hoofdstuk',
        text: 'Een aanbouw begint bij de vloer.',
        tasks: {
          add: 'Klik op **{chapter}**.',
          name: 'Typ `{exChapter}` als omschrijving.',
        },
      },
      item: {
        title: 'Een begrotingspost',
        text: 'In het hoofdstuk komt een post voor de betonvloer van 6 × 4 m.',
        tasks: {
          select: 'Klik op het hoofdstuk `{exChapter}`.',
          add: 'Klik op **{item}**; de post komt in dat hoofdstuk.',
          name: 'Typ `{exItem}` als omschrijving.',
          quantity: 'Typ `{exArea}` bij **{quantity}**.',
          unit: 'Kies `m²` bij **{unit}**.',
        },
      },
      line: {
        title: 'Een rekenregel',
        text: 'Wat een post kost, staat in zijn rekenregels.',
        tasks: {
          select: 'Klik op de post `{exItem}`.',
          add: 'Klik op **{line}**.',
          name: 'Typ `{exLine}` als omschrijving.',
        },
      },
      values: {
        title: 'Aantal, eenheid en prijs',
        text: 'De vloer is 15 cm dik: 24 × 0,15 = 3,6 m³ beton, voor 120 per m³.',
        tasks: {
          line: 'De rekenregel is weg. **{show}** zet hem terug.',
          type: 'Kies `{material}` bij **{costType}**.',
          quantity: 'Typ `{exQuantity}` bij **{quantity}**.',
          unit: 'Kies `m³` bij **{unit}**.',
          price: 'Typ `{exPrice}` bij **{price}**.',
        },
        done: '3,6 × 120 = 432.',
      },
      total: {
        title: 'Het totaal',
        text: 'Het beton kost 432: het eerste bedrag voor mevrouw Jansen. Het telt door in de post, het hoofdstuk en het totaal onderaan, waar ook de opslagen in zitten.\n\nEen echte begroting sla je op met `Ctrl+S`. Deze oefenbegroting kun je sluiten.',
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
