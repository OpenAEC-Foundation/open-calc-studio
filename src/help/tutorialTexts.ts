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
  /** In place of `text` in the browser, where the step shows something only the desktop app has (the report preview). */
  web?: string;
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
        title: 'Project details',
        text: 'Every estimate starts with whom it is for.',
        tasks: {
          open: 'Click **{projectData}** on the tab **{home}**.',
          name: 'Type `{exProject}` under **{projectName}**.',
          client: 'Type `{exClient}` under **{client}**.',
          country: 'Type `{netherlands}` under **{country}** and choose it.',
        },
        done: 'The country sets the VAT: 21 % in the Netherlands. **{next}** closes the window.',
      },
      chapter: {
        title: 'A chapter',
        text: 'An extension starts with its floor. What you type counts after Enter.',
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
        text: 'The concrete costs 432: the first figure for Mrs Jansen. It counts up into the item, the chapter and the total at the bottom: 522.72 with 21 % VAT. The markups are at 0 here; they come in a later tutorial.\n\nYou save a real estimate with `Ctrl+S`; this practice estimate needs no saving. Next come the walls.',
      },
    },
  },
  measurement: {
    title: 'Measuring the walls',
    summary: 'Mrs Jansen asks what the walls cost. You measure them with measurement lines, take off the sliding door and price the brickwork.',
    examples: {
      floor: 'Floor', chapter: 'Walls', post: 'Brick facade',
      back: 'Back wall', sides: 'Side walls', door: 'Sliding door',
      line: 'Bricks and mortar', area: '29', price: '45',
    },
    steps: {
      intro: {
        title: 'The walls',
        text: 'The floor is in: 432. Mrs Jansen calls again: "And the walls? I would like a big sliding door to the garden."\n\nYou measure the walls wall by wall, and take off the door: no bricks go there.',
      },
      post: {
        title: 'An item for the walls',
        text: 'The walls get a chapter of their own, with one item.',
        tasks: {
          add: 'Click **{chapter}**.',
          chapter: 'Type `{exChapter}` as its description.',
          select: 'Click the chapter `{exChapter}`.',
          item: 'Click **{item}**.',
          name: 'Type `{exPost}` as its description.',
          unit: 'Choose `m²` under **{unit}**.',
        },
      },
      start: {
        title: 'Measurement lines',
        text: 'Measurement lines add up the quantity of the item for you.',
        tasks: {
          select: 'Click the item `{exPost}`.',
          add: 'Click **{measurementLine}**.',
        },
      },
      back: {
        title: 'The back wall',
        text: 'The back wall is 6 m long and 2.5 m high. Width stays empty.',
        tasks: {
          name: 'Type `{exBack}` as its description.',
          sizes: 'Type `1` under **{count}**, `6` under **{length}** and `2.5` under **{height}**.',
        },
        done: '1 × 6 × 2.5 = 15 m².',
      },
      sides: {
        title: 'The side walls',
        text: 'Two walls of 4 m long and 2.5 m high, so the count is 2. Width stays empty.',
        tasks: {
          add: 'Click **{addLine}** under the measurement lines (not in the ribbon).',
          name: 'Type `{exSides}` as its description.',
          sizes: 'Type `2` under **{count}**, `4` under **{length}** and `2.5` under **{height}**.',
        },
        done: '2 × 4 × 2.5 = 20 m².',
      },
      door: {
        title: 'The sliding door',
        text: 'The opening is 3 m long, 2 m high. A count of −1 takes it off. Width stays empty.',
        tasks: {
          add: 'Click **{addLine}** under the measurement lines (not in the ribbon).',
          name: 'Type `{exDoor}` as its description.',
          sizes: 'Type `-1` under **{count}**, `3` under **{length}** and `2` under **{height}**.',
        },
        done: '15 + 20 − 6 = 29 m²: the door is off. **{next}** folds the lines in; the item keeps the 29 m².',
      },
      line: {
        title: 'A calculation line',
        text: 'Now the bricks and mortar for those 29 m².',
        tasks: {
          sum: 'The measurement lines do not add up to 29 m². **{show}** puts them right.',
          select: 'Click the item `{exPost}`.',
          add: 'Click **{line}**.',
          name: 'Type `{exLine}` as its description.',
        },
      },
      values: {
        title: 'Quantity, unit and price',
        text: 'Bricks and mortar cost 45 per m² of wall.',
        tasks: {
          line: 'The calculation line is gone. **{show}** puts it back.',
          type: 'Choose `{material}` under **{costType}**.',
          quantity: 'Type `{exArea}` under **{quantity}**.',
          unit: 'Choose `m²` under **{unit}**.',
          price: 'Type `{exPrice}` under **{price}**.',
        },
        done: '29 × 45 = 1,305.',
      },
      total: {
        title: 'The walls are measured',
        text: 'The bricks cost 1,305. Change a measurement line and the quantity of the item changes with it. The calculation line goes along: the arrow ↑ at its quantity means it follows the item.\n\nThe sliding door itself still has to go in: that is the next tutorial.',
      },
    },
  },
  library: {
    title: 'From the price library',
    summary: 'The sliding door still has to go in. You give it its own item in the walls chapter and take the door from the price library.',
    examples: {
      floor: 'Floor', chapter: 'Walls', post: 'Brick facade', bricks: 'Bricks and mortar',
      back: 'Back wall', sides: 'Side walls', door: 'Sliding door',
      article: 'Sliding door uPVC 3000 × 2000 mm', search: 'sliding',
      others: 'Window frame uPVC 1000 × 1500 mm|Front door complete|Lift-and-slide door timber 4000 × 2400 mm',
      category: 'Practice library',
    },
    steps: {
      intro: {
        title: 'The door itself',
        text: 'The sliding door is taken off the brickwork, but the door itself is not in the estimate yet. You do not type its price: you take it from the price library.\n\nWhile this tutorial runs, the library has a small practice list with prices.',
      },
      post: {
        title: 'A second item in the chapter',
        text: 'A chapter holds as many items as you need: the door goes next to the brickwork.',
        tasks: {
          select: 'Click the chapter `{exChapter}`.',
          add: 'Click **{item}**.',
          name: 'Type `{exDoor}` as its description.',
          quantity: 'Type `1` under **{quantity}**.',
          unit: 'Choose `{pieceUnit}` under **{unit}**.',
        },
      },
      pick: {
        title: 'From the library',
        text: 'The library puts the line in with its code, unit and price.',
        tasks: {
          post: 'The item for the door is not right yet. **{show}** puts it right.',
          select: 'Click the item `{exDoor}`.',
          open: 'Click **{priceLibrary}**.',
          pick: 'Type `{exSearch}` and double-click **{exArticle}**.',
          quantity: 'Type `1` under **{quantity}**.',
        },
        done: '1 × 2,450 = 2,450.',
      },
      total: {
        title: 'The door is in',
        text: 'The door costs 2,450. When its price in the library changes later, you can have this line updated.\n\nIn the next tutorial the bricklayer and the markups go in.',
      },
    },
  },
  hours: {
    title: 'Hours and markups',
    summary: 'Someone has to lay the bricks. You add the bricklayer\'s hours, set the hourly rate and the markups, and see what the extension costs.',
    examples: {
      floor: 'Floor', chapter: 'Walls', post: 'Brick facade', bricks: 'Bricks and mortar',
      back: 'Back wall', sides: 'Side walls', door: 'Sliding door',
      line: 'Bricklaying', area: '29', perUnit: '0.8', rate: '55', overhead: '8', profit: '5', vat: '21',
      fitting: 'Fitting the door', fittingHours: '4',
    },
    steps: {
      intro: {
        title: 'Who lays the bricks?',
        text: 'Mrs Jansen asks: "So the walls cost 1,305?" Not yet: that is only the bricks. A bricklayer lays them, and the contractor wants to earn something too.\n\nYou add the hours, then the markups.',
      },
      line: {
        title: 'A line for the work',
        text: 'The work goes on its own line, under the walls.',
        tasks: {
          select: 'Click the item `{exPost}`.',
          add: 'Click **{line}**.',
          name: 'Type `{exLine}` as its description.',
        },
      },
      values: {
        title: 'Hours per m²',
        text: 'A bricklayer needs 0.8 hours for each m² of wall.',
        tasks: {
          line: 'The line for the work is gone. **{show}** puts it back.',
          type: 'Choose `{labour}` under **{costType}**.',
          quantity: 'Type `{exArea}` under **{quantity}**.',
          unit: 'Choose `m²` under **{unit}**.',
          perUnit: 'Type `{exPerUnit}` under **{perUnit}**.',
          group: 'Choose `A` under **{hourlyWage}**. A is a wage group: every line with A uses the same hourly rate, now {rateA}.',
        },
        done: '29 × 0.8 = 23.2 hours × {rateA} (group A).',
      },
      fitting: {
        title: 'Fitting the door',
        text: 'The door does not fit itself either: 4 hours. Here you type the hours straight in.',
        tasks: {
          select: 'Click the item `{exDoor}`.',
          add: 'Click **{line}**.',
          name: 'Type `{exFitting}` as its description.',
          type: 'Choose `{labour}` under **{costType}**.',
          unit: 'Choose `{hourUnit}` under **{unit}**.',
          quantity: 'Type `{exFittingHours}` under **{quantity}**.',
          group: 'Look under **{hourlyWage}**: it should say `A`, and it does so by itself.',
        },
        done: 'A labour line in hours gets group A by itself: 4 hours × {rateA}.',
      },
      rate: {
        title: 'The rate of group A',
        text: 'Group A is your craftsmen, now {rateA} an hour. Yours cost 55: every line in A uses it.',
        tasks: {
          line: 'The line for the work is not right yet. **{show}** puts it right.',
          open: 'Click **{hoursView}** on the left.',
          rate: 'Type `{exRate}` under **{rate}** for group A and press Enter.',
        },
        done: 'See the row of group A: 23.2 + 4 = 27.2 hours × 55 = 1,496, for both lines at once.',
      },
      markups: {
        title: 'The markups',
        text: 'They were 0 here. Now the contractor\'s share goes on top.',
        tasks: {
          overhead: 'Type `{exOverhead}` at **{overhead}**: office, van and tools.',
          profit: 'Type `{exProfit}` at **{profit}**: what the contractor earns.',
        },
        done: '5,683 + 8 % = 6,137.64. The profit goes on top of that: + 5 % = 6,444.52.',
      },
      vat: {
        title: 'The VAT',
        text: 'Nothing to do here: the VAT came with the country you chose. **{vat}** is 21 % over everything above it, 6,444.52: that is 1,353.35.\n\n**{vatLow}** (9 %) stays empty: nothing in this estimate falls under the low rate.',
      },
      total: {
        title: 'What it costs',
        text: 'Floor 432, bricks 1,305, the door 2,450 and 27.2 hours of work 1,496: 5,683 of direct costs. With the markups that is 6,444.52, and with VAT 7,797.87: the price for Mrs Jansen.\n\nIn the next tutorial you make the quotation for Mrs Jansen.',
      },
    },
  },
  report: {
    title: 'The quotation',
    summary: 'Mrs Jansen wants the price on paper. You make the report for her, with the price including VAT.',
    examples: { budget: '8,000' },
    steps: {
      intro: {
        title: 'Will it fit?',
        text: 'Mrs Jansen has saved 8,000 for the extension. She asks for the price on paper.\n\nThe estimate is done; now the report for her.',
      },
      open: {
        title: 'The report',
        text: 'The report for the client is called **{clientReport}**: the contract sum per chapter.',
        web: 'The report for the client is called **{clientReport}**. The browser does not show it here: **{file} → {filePrint}** does.',
        tasks: {
          view: 'Click **{reportsView}** on the left.',
          report: 'Click **{clientReport}** on the tab **{reportsTab}**. The button that is already shaded is the report open now.',
        },
      },
      total: {
        title: 'It fits',
        text: 'Floor, walls and door cost 7,797.87 including VAT, and Mrs Jansen has 8,000: it fits, just. **{print}** opens the report as a PDF, to save and send her.\n\nThat was the last tutorial: you have made a whole estimate.',
        web: 'Floor, walls and door cost 7,797.87 including VAT, and Mrs Jansen has 8,000: it fits, just. In the browser you see and print the report with **{file} → {filePrint}**.\n\nThat was the last tutorial: you have made a whole estimate.',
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
          country: 'Typ `{netherlands}` bij **{country}** en kies het.',
        },
        done: 'Het land zet de btw goed: 21 % in Nederland. **{next}** sluit het venster.',
      },
      chapter: {
        title: 'Een hoofdstuk',
        text: 'Een aanbouw begint bij de vloer. Wat je typt, telt pas na Enter.',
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
        text: 'Het beton kost 432: het eerste bedrag voor mevrouw Jansen. Het telt door in de post, het hoofdstuk en het totaal onderaan: 522,72 met 21 % btw. De opslagen staan hier op 0; die komen in een latere oefening.\n\nEen echte begroting sla je op met `Ctrl+S`; deze oefenbegroting hoef je niet te bewaren. Hierna komen de muren.',
      },
    },
  },
  measurement: {
    title: 'Meten met meetregels',
    summary: 'Mevrouw Jansen vraagt wat de muren kosten. Je meet ze op met meetregels, trekt de schuifpui eraf en begroot het metselwerk.',
    examples: {
      floor: 'Vloer', chapter: 'Wanden', post: 'Gevelmetselwerk',
      back: 'Achterwand', sides: 'Zijwanden', door: 'Schuifpui',
      line: 'Stenen en mortel', area: '29', price: '45',
    },
    steps: {
      intro: {
        title: 'De muren',
        text: 'De vloer staat erin: 432. Mevrouw Jansen belt weer: "En de muren? Ik wil graag een grote schuifpui naar de tuin."\n\nJe meet de muren één voor één op, en trekt de pui eraf: daar komen geen stenen.',
      },
      post: {
        title: 'Een post voor de muren',
        text: 'De muren krijgen een eigen hoofdstuk, met één post.',
        tasks: {
          add: 'Klik op **{chapter}**.',
          chapter: 'Typ `{exChapter}` als omschrijving.',
          select: 'Klik op het hoofdstuk `{exChapter}`.',
          item: 'Klik op **{item}**.',
          name: 'Typ `{exPost}` als omschrijving.',
          unit: 'Kies `m²` bij **{unit}**.',
        },
      },
      start: {
        title: 'Meetregels',
        text: 'Meetregels tellen de hoeveelheid van de post voor je op.',
        tasks: {
          select: 'Klik op de post `{exPost}`.',
          add: 'Klik op **{measurementLine}**.',
        },
      },
      back: {
        title: 'De achterwand',
        text: 'De achterwand is 6 m lang en 2,5 m hoog. Breedte blijft leeg.',
        tasks: {
          name: 'Typ `{exBack}` als omschrijving.',
          sizes: 'Typ `1` bij **{count}**, `6` bij **{length}** en `2,5` bij **{height}**.',
        },
        done: '1 × 6 × 2,5 = 15 m².',
      },
      sides: {
        title: 'De zijwanden',
        text: 'Twee muren van 4 m lang en 2,5 m hoog, dus het aantal is 2. Breedte blijft leeg.',
        tasks: {
          add: 'Klik op **{addLine}** onder de meetregels (niet in het lint).',
          name: 'Typ `{exSides}` als omschrijving.',
          sizes: 'Typ `2` bij **{count}**, `4` bij **{length}** en `2,5` bij **{height}**.',
        },
        done: '2 × 4 × 2,5 = 20 m².',
      },
      door: {
        title: 'De schuifpui',
        text: 'Het gat is 3 m lang en 2 m hoog. Aantal −1 trekt het eraf. Breedte blijft leeg.',
        tasks: {
          add: 'Klik op **{addLine}** onder de meetregels (niet in het lint).',
          name: 'Typ `{exDoor}` als omschrijving.',
          sizes: 'Typ `-1` bij **{count}**, `3` bij **{length}** en `2` bij **{height}**.',
        },
        done: '15 + 20 − 6 = 29 m²: de pui is eraf. **{next}** klapt de meetregels in; de post houdt de 29 m².',
      },
      line: {
        title: 'Een rekenregel',
        text: 'Nu de stenen en mortel voor die 29 m².',
        tasks: {
          sum: 'De meetregels komen niet op 29 m². **{show}** zet ze goed.',
          select: 'Klik op de post `{exPost}`.',
          add: 'Klik op **{line}**.',
          name: 'Typ `{exLine}` als omschrijving.',
        },
      },
      values: {
        title: 'Aantal, eenheid en prijs',
        text: 'Stenen en mortel kosten 45 per m² muur.',
        tasks: {
          line: 'De rekenregel is weg. **{show}** zet hem terug.',
          type: 'Kies `{material}` bij **{costType}**.',
          quantity: 'Typ `{exArea}` bij **{quantity}**.',
          unit: 'Kies `m²` bij **{unit}**.',
          price: 'Typ `{exPrice}` bij **{price}**.',
        },
        done: '29 × 45 = 1.305.',
      },
      total: {
        title: 'De muren zijn gemeten',
        text: 'De stenen kosten 1.305. Pas je een meetregel aan, dan verandert de hoeveelheid van de post mee. De rekenregel gaat ook mee: het pijltje ↑ bij zijn aantal betekent dat hij de post volgt.\n\nDe schuifpui zelf moet er nog in: dat is de volgende oefening.',
      },
    },
  },
  library: {
    title: 'Uit de prijsbibliotheek',
    summary: 'De schuifpui moet er nog in. Je geeft hem een eigen post in het hoofdstuk Wanden en haalt de pui uit de prijsbibliotheek.',
    examples: {
      floor: 'Vloer', chapter: 'Wanden', post: 'Gevelmetselwerk', bricks: 'Stenen en mortel',
      back: 'Achterwand', sides: 'Zijwanden', door: 'Schuifpui',
      article: 'Schuifpui kunststof 3000 × 2000 mm', search: 'schuifpui',
      others: 'Kozijn kunststof 1000 × 1500 mm|Voordeur compleet|Hefschuifdeur hout 4000 × 2400 mm',
      category: 'Oefenbibliotheek',
    },
    steps: {
      intro: {
        title: 'De pui zelf',
        text: 'De schuifpui is van het metselwerk afgetrokken, maar staat zelf nog niet in de begroting. Zijn prijs typ je niet: die haal je uit de prijsbibliotheek.\n\nZolang deze oefening loopt, staat er een kleine oefenlijst met prijzen in de bibliotheek.',
      },
      post: {
        title: 'Een tweede post in het hoofdstuk',
        text: 'Een hoofdstuk heeft zoveel posten als nodig: de pui komt naast het metselwerk.',
        tasks: {
          select: 'Klik op het hoofdstuk `{exChapter}`.',
          add: 'Klik op **{item}**.',
          name: 'Typ `{exDoor}` als omschrijving.',
          quantity: 'Typ `1` bij **{quantity}**.',
          unit: 'Kies `{pieceUnit}` bij **{unit}**.',
        },
      },
      pick: {
        title: 'Uit de bibliotheek',
        text: 'De bibliotheek zet de regel erin met code, eenheid en prijs.',
        tasks: {
          post: 'De post voor de pui klopt nog niet. **{show}** zet hem goed.',
          select: 'Klik op de post `{exDoor}`.',
          open: 'Klik op **{priceLibrary}**.',
          pick: 'Typ `{exSearch}` en dubbelklik op **{exArticle}**.',
          quantity: 'Typ `1` bij **{quantity}**.',
        },
        done: '1 × 2.450 = 2.450.',
      },
      total: {
        title: 'De pui zit erin',
        text: 'De pui kost 2.450. Verandert de prijs later in de bibliotheek, dan kun je deze regel laten bijwerken.\n\nIn de volgende oefening komen de metselaar en de opslagen erbij.',
      },
    },
  },
  hours: {
    title: 'Uren en opslagen',
    summary: 'Iemand moet de stenen leggen. Je zet de uren van de metselaar erin, het uurloon en de opslagen, en ziet wat de aanbouw kost.',
    examples: {
      floor: 'Vloer', chapter: 'Wanden', post: 'Gevelmetselwerk', bricks: 'Stenen en mortel',
      back: 'Achterwand', sides: 'Zijwanden', door: 'Schuifpui',
      line: 'Metselen', area: '29', perUnit: '0,8', rate: '55', overhead: '8', profit: '5', vat: '21',
      fitting: 'Pui plaatsen', fittingHours: '4',
    },
    steps: {
      intro: {
        title: 'Wie legt de stenen?',
        text: 'Mevrouw Jansen vraagt: "Dus de muren kosten 1.305?" Nog niet: dat zijn alleen de stenen. Een metselaar legt ze, en de aannemer wil er ook iets aan verdienen.\n\nJe zet eerst de uren erin, dan de opslagen.',
      },
      line: {
        title: 'Een regel voor het werk',
        text: 'Het werk krijgt een eigen regel, onder de muren.',
        tasks: {
          select: 'Klik op de post `{exPost}`.',
          add: 'Klik op **{line}**.',
          name: 'Typ `{exLine}` als omschrijving.',
        },
      },
      values: {
        title: 'Uren per m²',
        text: 'Een metselaar doet 0,8 uur over elke m² muur.',
        tasks: {
          line: 'De regel voor het werk is weg. **{show}** zet hem terug.',
          type: 'Kies `{labour}` bij **{costType}**.',
          quantity: 'Typ `{exArea}` bij **{quantity}**.',
          unit: 'Kies `m²` bij **{unit}**.',
          perUnit: 'Typ `{exPerUnit}` bij **{perUnit}**.',
          group: 'Kies `A` bij **{hourlyWage}**. A is een loongroep: elke regel met A rekent met hetzelfde uurloon, nu {rateA}.',
        },
        done: '29 × 0,8 = 23,2 uur × {rateA} (groep A).',
      },
      fitting: {
        title: 'De pui plaatsen',
        text: 'De pui zet zichzelf er ook niet in: 4 uur. Hier typ je de uren direct.',
        tasks: {
          select: 'Klik op de post `{exDoor}`.',
          add: 'Klik op **{line}**.',
          name: 'Typ `{exFitting}` als omschrijving.',
          type: 'Kies `{labour}` bij **{costType}**.',
          unit: 'Kies `{hourUnit}` bij **{unit}**.',
          quantity: 'Typ `{exFittingHours}` bij **{quantity}**.',
          group: 'Kijk bij **{hourlyWage}**: daar hoort `A` te staan, en dat gaat vanzelf.',
        },
        done: 'Een arbeidsregel in uren krijgt vanzelf groep A: 4 uur × {rateA}.',
      },
      rate: {
        title: 'Het tarief van groep A',
        text: 'Groep A zijn je vakmensen, nu {rateA} per uur. Bij jou is dat 55, voor elke regel in A.',
        tasks: {
          line: 'De regel voor het werk klopt nog niet. **{show}** zet hem goed.',
          open: 'Klik links op **{hoursView}**.',
          rate: 'Typ `{exRate}` bij **{rate}** van groep A en druk op Enter.',
        },
        done: 'Kijk naar de rij van groep A: 23,2 + 4 = 27,2 uur × 55 = 1.496, voor beide regels tegelijk.',
      },
      markups: {
        title: 'De opslagen',
        text: 'Die stonden hier op 0. Nu komt het deel van de aannemer erbij.',
        tasks: {
          overhead: 'Typ `{exOverhead}` bij **{overhead}**: kantoor, bus en gereedschap.',
          profit: 'Typ `{exProfit}` bij **{profit}**: wat de aannemer verdient.',
        },
        done: '5.683 + 8 % = 6.137,64. De winst komt daar overheen: + 5 % = 6.444,52.',
      },
      vat: {
        title: 'De btw',
        text: 'Hier hoef je niets te doen: de btw kwam met het land dat je koos. **{vat}** is 21 % over alles erboven, 6.444,52: dat is 1.353,35.\n\n**{vatLow}** (9 %) blijft leeg: niets in deze begroting valt onder het lage tarief.',
      },
      total: {
        title: 'Wat het kost',
        text: 'Vloer 432, stenen 1.305, de pui 2.450 en 27,2 uur werk 1.496: 5.683 aan directe kosten. Met de opslagen is dat 6.444,52, en met btw 7.797,87: de prijs voor mevrouw Jansen.\n\nIn de volgende oefening maak je de offerte voor mevrouw Jansen.',
      },
    },
  },
  report: {
    title: 'De offerte',
    summary: 'Mevrouw Jansen wil de prijs op papier. Je maakt het rapport voor haar, met de prijs inclusief btw.',
    examples: { budget: '8.000' },
    steps: {
      intro: {
        title: 'Past het?',
        text: 'Mevrouw Jansen heeft 8.000 gespaard voor de aanbouw. Ze vraagt de prijs op papier.\n\nDe begroting is klaar; nu het rapport voor haar.',
      },
      open: {
        title: 'Het rapport',
        text: 'Het rapport voor de klant heet **{clientReport}**: de aanneemsom per hoofdstuk.',
        web: 'Het rapport voor de klant heet **{clientReport}**. In de browser zie je het hier niet, wel via **{file} → {filePrint}**.',
        tasks: {
          view: 'Klik links op **{reportsView}**.',
          report: 'Klik op **{clientReport}** op het tabblad **{reportsTab}**. De knop die al gekleurd is, is het rapport dat nu openstaat.',
        },
      },
      total: {
        title: 'Het past',
        text: 'Vloer, muren en pui kosten 7.797,87 inclusief btw, en mevrouw Jansen heeft 8.000: het past, net. **{print}** opent het rapport als PDF; die kun je bewaren en haar sturen.\n\nDat was de laatste oefening: je hebt een hele begroting gemaakt.',
        web: 'Vloer, muren en pui kosten 7.797,87 inclusief btw, en mevrouw Jansen heeft 8.000: het past, net. In de browser bekijk en print je het rapport via **{file} → {filePrint}**.\n\nDat was de laatste oefening: je hebt een hele begroting gemaakt.',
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
