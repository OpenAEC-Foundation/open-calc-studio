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
 * An exercise, not a tour: each card gives one task in a sentence or two, and
 * lists what to type on lines of its own (a single line break starts a new
 * line). The exercise is one small job and the cards say exactly what to
 * type: no "for example", because the app checks for these words and numbers
 * (see `tutorialSteps.ts`) and nobody should have to guess what it wants. The
 * story of the job is on the first card, so the cards after it stay short. A
 * hint says what to do next; it shows over the Next button while the step is
 * not done, so it is written as the next thing to do.
 */
export interface TutorialStepText {
  title: string;
  /** The task. */
  text: string;
  /** Shown once the app sees the result in the estimate. */
  done?: string;
  /** What to do next, per name the check of the step returns. */
  hints?: Record<string, string>;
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
      quantity: '3.6', price: '120',
    },
    steps: {
      intro: {
        title: 'An extension for Mrs Jansen',
        text: 'Mrs Jansen calls. Her kitchen is too small now that the grandchildren come for dinner every Sunday. She wants an extension of 6 by 4 metres, but money is tight. Will it fit her budget?\n\nYou work that out, starting with the floor. Stuck? **{show}** does the step for you.',
      },
      project: {
        title: 'Project data',
        text: 'Click **{projectData}** on the tab **{home}** and fill in:\n\n**{projectName}** `{exProject}`\n**{client}** `{exClient}`',
        done: 'Right. Country and currency are in this window too, for later. **{next}** closes it.',
        hints: {
          name: 'Type `{exProject}` under **{projectName}**.',
          client: 'Type `{exClient}` under **{client}**.',
        },
      },
      chapter: {
        title: 'A chapter',
        text: 'An extension starts with its floor. Click **{chapter}** and type `{exChapter}` as its description.',
        done: 'The chapter is in the estimate.',
        hints: {
          none: 'Click **{chapter}** first.',
          name: 'Type `{exChapter}` as the description of the chapter.',
        },
      },
      item: {
        title: 'An estimate item',
        text: 'The chapter gets an item for the concrete floor. Click the chapter, then **{item}**, and type `{exItem}`.',
        done: 'The item is in the chapter.',
        hints: {
          none: 'Click the chapter and then **{item}**.',
          name: 'Type `{exItem}` as the description of the item.',
        },
      },
      line: {
        title: 'A calculation line',
        text: 'What an item costs is in its calculation lines. Click the item, then **{line}**, and type `{exLine}`.',
        done: 'The calculation line is under the item.',
        hints: {
          none: 'Click the item and then **{line}**.',
          name: 'Type `{exLine}` as the description of the calculation line.',
        },
      },
      values: {
        title: 'Quantity, unit and price',
        text: 'The floor is 6 × 4 m and 15 cm thick: 3.6 m³ of concrete, at 120 per m³. Fill in on the calculation line:\n\n**{quantity}** `{exQuantity}`\n**{unit}** `m³`\n**{price}** `{exPrice}`',
        done: '3.6 × 120 = 432.',
        hints: {
          line: 'The calculation line is gone. **{show}** puts it back.',
          quantity: 'Type `{exQuantity}` under **{quantity}**.',
          unit: 'Choose `m³` under **{unit}**.',
          price: 'Type `{exPrice}` under **{price}**.',
        },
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
      quantity: '3,6', price: '120',
    },
    steps: {
      intro: {
        title: 'Een aanbouw voor mevrouw Jansen',
        text: 'Mevrouw Jansen belt. Haar keuken is te klein nu de kleinkinderen elke zondag komen eten. Ze wil een aanbouw van 6 bij 4 meter, maar haar budget is krap. Past het?\n\nDat reken jij uit, te beginnen bij de vloer. Kom je er niet uit? **{show}** doet de stap voor je.',
      },
      project: {
        title: 'Projectgegevens',
        text: 'Klik op het tabblad **{home}** op **{projectData}** en vul in:\n\n**{projectName}** `{exProject}`\n**{client}** `{exClient}`',
        done: 'Klopt. Land en valuta staan ook in dit venster, voor later. **{next}** sluit het.',
        hints: {
          name: 'Typ `{exProject}` bij **{projectName}**.',
          client: 'Typ `{exClient}` bij **{client}**.',
        },
      },
      chapter: {
        title: 'Een hoofdstuk',
        text: 'Een aanbouw begint bij de vloer. Klik op **{chapter}** en typ als omschrijving `{exChapter}`.',
        done: 'Het hoofdstuk staat in de begroting.',
        hints: {
          none: 'Klik eerst op **{chapter}**.',
          name: 'Typ `{exChapter}` als omschrijving van het hoofdstuk.',
        },
      },
      item: {
        title: 'Een begrotingspost',
        text: 'In het hoofdstuk komt een post voor de betonvloer. Klik op het hoofdstuk, dan op **{item}**, en typ `{exItem}`.',
        done: 'De post staat in het hoofdstuk.',
        hints: {
          none: 'Klik op het hoofdstuk en dan op **{item}**.',
          name: 'Typ `{exItem}` als omschrijving van de post.',
        },
      },
      line: {
        title: 'Een rekenregel',
        text: 'Wat een post kost, staat in zijn rekenregels. Klik op de post, dan op **{line}**, en typ `{exLine}`.',
        done: 'De rekenregel staat onder de post.',
        hints: {
          none: 'Klik op de post en dan op **{line}**.',
          name: 'Typ `{exLine}` als omschrijving van de rekenregel.',
        },
      },
      values: {
        title: 'Aantal, eenheid en prijs',
        text: 'De vloer is 6 × 4 m en 15 cm dik: 3,6 m³ beton, voor 120 per m³. Vul op de rekenregel in:\n\n**{quantity}** `{exQuantity}`\n**{unit}** `m³`\n**{price}** `{exPrice}`',
        done: '3,6 × 120 = 432.',
        hints: {
          line: 'De rekenregel is weg. **{show}** zet hem terug.',
          quantity: 'Typ `{exQuantity}` bij **{quantity}**.',
          unit: 'Kies `m³` bij **{unit}**.',
          price: 'Typ `{exPrice}` bij **{price}**.',
        },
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
