/**
 * Every command of Open Calc Studio (#236): its name, what it does and its parameters. `npm run generate:commands` turns
 * this into src/commands/commands.json (read by the app, the MCP server and later calc-cli) and docs/commands.md. What a
 * command does is in src/commands/handlers; a test checks that the two have the same names.
 *
 * A name is `group.name`. IT NEVER CHANGES ONCE RELEASED, and neither do the names of parameters and values: scripts use
 * them. Something new comes next to the old. So rather leave a command out than add it with a name that is not right yet.
 *
 * - English, in the words of the shared IFCX schema (src/services/ifcx/calcSchema.ts), also where the code has a Dutch name.
 * - `id` is the thing the group is about, anything else is `<kind>Id`: `row.get {id}`, `quantity.getSource {rowId}`.
 * - add, remove, set (fill in fields, or set… with `on`, true or false), show (bring on the screen). An answer uses the same
 *   names: a list is under the name of what it lists, remove answers with `removedIds`, a change with before and after.
 * - An amount without "WithVat" in its name is without VAT.
 * - Words that people use for it and that are not in its name or description go in keywords.mjs.
 * - Everything the assistant cannot guess is in the description: units, what a value is counted over, what goes with it.
 */
const about = (schema, description) => ({ ...schema, description });
const text = { type: 'string' }, name = { type: 'string', minLength: 1 }, number = { type: 'number' }, yes = { type: 'boolean' };
const emptyNumber = { type: ['number', 'null'] };
const whole = { type: 'integer', minimum: 0 }, page = { type: 'integer', minimum: 1 };
const DAY = '^\\d{4}-\\d{2}-\\d{2}$';
const day = about({ type: 'string', pattern: DAY }, 'YYYY-MM-DD.'), emptyDay = about({ type: ['string', 'null'], pattern: DAY }, 'YYYY-MM-DD, or null for none.');
const between = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const list = (items, more = {}) => ({ type: 'array', items, ...more });
const some = items => list(items, { minItems: 1 });
const oneOf = (...values) => ({ enum: values });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
/** Fields to fill in: at least one, and only what is given changes. */
const fields = properties => ({ ...object(properties, []), minProperties: 1 });
const optional = schema => ({ ...schema, optional: true });

const changes = { changes: true }, screen = { needsApp: true };
const on = { on: yes };
const id = { id: text };

const UNITS = oneOf('st', 'm', 'm²', 'm³', 'kg', 'ton', 'uur', 'dgn', 'km', 'keer', 'ls', 'week', 'mnd', 'post', '%', 'pm');
const ROW_KINDS = ['chapter', 'item', 'controlItem', 'resource', 'text', 'blankLine'];
const RATE_GROUPS = ['A', 'B', 'C'];
const REPORTS = oneOf('bouw1', 'ibis', 'clientBudget', 'workDescription', 'mainContract', 'subcontract', 'tenderSchedule', 'postCalculation', 'measurementSheet',
  'mediciones', 'presupuestoMediciones', 'presupuesto', 'resumen', 'cuadroPrecios1', 'cuadroPrecios2', 'justificacionPrecios', 'listadoRecursos',
  'orderList', 'largestItems', 'chapterCosts');
const PAPER = oneOf('A4', 'A3', 'Letter', 'Tabloid'), ORIENTATION = oneOf('portrait', 'landscape');
const REVIEWS = oneOf('all', 'price', 'source', 'unit');
/** One page of a long answer. */
const paged = { limit: optional(about({ type: 'integer', minimum: 1, maximum: 500 }, 'Without it 100.')), offset: optional(whole) };
const path = about(name, 'Full path, with the extension.');
const overwrite = optional(about(yes, 'Needed when the file exists.'));
const base64 = about(name, 'The bytes of the file, as base64.');
const elements = list({ type: 'integer' });
const points = list(object({ x: number, y: number }));

/** What a row can hold. Which fields go with which kind of row is in src/commands/rowFields.ts. */
const ROW_VALUES = {
  code: text,
  description: text,
  unit: about(UNITS, 'st = piece, uur = hour, dgn = day, keer = times, ls = lump sum, mnd = month, post = item, pm = to be decided. On an empty labour row uur fills in rate group A and norm 1; another unit clears these again.'),
  quantity: about(emptyNumber, 'For a resource the amount for the whole item, so usually the quantity of the item; empty counts as 0. Resources do not follow when the quantity of their item changes, except with row.setMeasurementLines.'),
  price: about(emptyNumber, 'Price per unit. An item takes the sum of its resources instead, once these have an amount. On a resource with a labour rate it comes on top of the wage.'),
  resourceKind: about(oneOf('labour', 'material', 'equipment', 'subcontractor', 'other', null), 'Resource only.'),
  norm: about(emptyNumber, 'Resource only. With a labour rate, or for labour: hours per unit. Without: usage per unit, which multiplies the amount; leave it empty when quantity is the usage.'),
  productionCapacity: about(emptyNumber, 'Resource only. Divides norm.'),
  labourRateGroup: about(oneOf(...RATE_GROUPS, null), 'Resource only. The hourly rate of this group (labourRates in project.summary). Clears labourRate.'),
  labourRate: about({ type: ['number', 'null'], exclusiveMinimum: 0 }, 'Resource only. An hourly rate of its own instead of the group. Clears labourRateGroup.'),
  vatRate: about(oneOf('high', 'low', null), 'Chapter, item, controlItem or resource; what is below takes it over. null: as the row above it.'),
  settlement: about(oneOf('adjustable', 'offer', 'notAdjustable', 'fictitious', null), 'Chapter only (RAW).'),
  notes: text,
  bold: about(yes, 'Text and blankLine only, like the next four.'),
  italic: yes,
  underline: yes,
  align: oneOf('left', 'center', 'right'),
  textSize: about({ type: ['number', 'null'], minimum: 4, maximum: 72 }, 'In points.'),
};
const rowValues = fields(ROW_VALUES);
const newRow = children => ({ kind: oneOf(...ROW_KINDS), values: optional(rowValues), children });
const newRows = depth => some(depth === 0
  ? about(object({ kind: oneOf(...ROW_KINDS), values: rowValues }, ['kind']), 'The same again, without children.')
  : object(newRow(newRows(depth - 1)), ['kind']));

export const commands = [
  // Documents and files
  ['document.inspect', 'Start here: what the estimate in front is. Its file and whether there are unsaved changes, the totals, how many rows, spreadsheets, drawings, models, variants and versions it has, and what is on the screen. project.summary, row.list and the other list commands read the rest.', {}],
  ['file.list', 'The open estimates: id, name, path and whether there are unsaved changes.', {}],
  ['file.new', 'Open a new estimate in its own tab, with this name. It starts with the usual markups, VAT and rounding already filled in (markup.list has them), and has no file until file.save. With templateId it starts with the rows, prices, markups and rates of that template.',
    { name: optional(name), templateId: optional(about(text, 'From template.list.')) }, changes],
  ['file.open', 'Open a file from this computer in its own tab: an estimate (.ifcCalc, .ifcx, .ocs) or one of another program (.xlsx, .bc3, .x83, .rsx and more). One that is open already comes to the front. Not for a drawing (drawing.add), a building model (model.add) or a price list (library.import).', { path }, { changes: true, desktopOnly: true }],
  ['file.save', 'Save the estimate in its own file. With path in another file, which is its file from then on: .ifcx, or .ifcCalc. merged in the answer: someone else changed the estimate in that .ifcx file too; both are saved and shown, and changes names the rows. file.export writes a copy, and other formats.', { path: optional(path), overwrite }, { changes: true, desktopOnly: true }],
  ['file.activate', 'Bring an open estimate to the front. All other commands work on the one in front.', id, screen],
  ['file.close', 'Close an estimate. With unsaved changes it is refused, unless discard is true; file.save saves it first.', { id: text, discard: optional(about(yes, 'Throw unsaved changes away.')) }, screen],
  ['file.import', 'Open an estimate from the bytes of a file, in a new tab; file.open takes a path. format is only needed when the extension does not say it, such as CUF in an .xml. For a price list use library.import.',
    { fileName: about(name, 'With the extension.'), dataBase64: base64, format: optional(oneOf('cuf', 'tradxml', 'rsx', 's01', 'sufx', 'rsu')) }, changes],
  ['file.export', 'Write a copy of the estimate to a file: native (its own format, or IFCX when the path ends in .ifcx), ifc (cost structure) or for another program. excel is the estimate in the report language, with formulas; tenderSchedule is the Dutch one. wpcalc needs the Windows Access driver.',
    { path, format: oneOf('native', 'ifc', 'bc3', 'onlv', 'cuf', 'tradxml', 'rsx', 'excel', 'tenderSchedule', 'wpcalc'), overwrite }, { changes: true, desktopOnly: true }],
  ['template.list', 'The templates to start an estimate from: those saved on this computer, and those of the app (builtIn). file.new with templateId starts from one.', {}],
  ['template.save', 'Keep the estimate in front as a template on this computer: its rows, texts, prices, norms, markups, rates and variants. Project data, client, company, contract, quotation, spreadsheets, versions, history and links to drawings, models and files stay out. The estimate does not change.',
    { name, keepQuantities: optional(about(yes, 'Without it true.')), overwrite: optional(about(yes, 'Needed when there is a template with this name.')) }, changes],
  ['template.rename', 'Give a template on this computer another name.', { id: text, name }, changes],
  ['template.remove', 'Remove a template from this computer. Estimates that were made from it stay as they are. There is no undo.', id, changes],
  ['edit.undo', 'Take the last change of the rows back. Labour rates, currency and variants go with it, and making, changing or removing one measurement on a drawing. Project text, a drawing itself, its scale, imported measurements and spreadsheets do not (sheet.undo).', {}, changes],
  ['edit.redo', 'Do the change again that edit.undo took back.', {}, changes],
  ['edit.copy', 'Copy rows, with everything below them, for edit.paste. They go to the clipboard of the app, in place of what the person had there, not to the one of the computer.', { ids: some(text) }, screen],
  ['edit.cut', 'Cut rows, with everything below them: edit.paste moves them, also to another estimate. They stay where they are until then.', { ids: some(text) }, screen],
  ['edit.paste', 'Paste the rows of edit.copy or edit.cut at the nearest place where they can be: after a row, or in it. Returns the ids.', { atId: optional(about(text, 'Without it the row that is selected in the grid.')) }, changes],

  // Rows
  ['row.list', 'Read rows of the estimate, in order: chapters, items, resources and text. markup.list has the markups. With variants also the rows that are not on the screen (variantId). Amounts are without VAT.',
    { parentId: optional(about(text, 'Only the rows right below this one; "root" for the top level.')), kind: optional(oneOf(...ROW_KINDS)),
      search: optional(about(text, 'Words in the description or the code.')), ...paged }],
  ['row.get', 'Read one row with everything in it, also its notes and measurement lines.', id],
  ['row.add', 'Add rows, with everything below them, in one step. An item is a line of the estimate with a quantity, a unit and a price (begrotingspost). A resource is the labour, material or equipment that an item is made of. A controlItem (bewakingspost) keeps resources together inside an item. A chapter holds chapters or items, an item holds resources and control items; text and blankLine go in any of these. Returns the ids and totals in the same shape.',
    { rows: newRows(3), parentId: optional(about(text, 'The row they go into; without it the top level, for a chapter, item or blankLine.')), afterId: optional(about(text, 'The row there that they come after; without it at the end.')), beforeId: optional(about(text, 'The row there that they come before, instead of afterId.')) }, changes],
  ['row.set', 'Fill in fields of a row; the others stay. Returns the row.', { id: text, values: rowValues }, changes],
  ['row.setMany', 'Fill in fields of several rows at once: all of them or, when one is wrong, none. Returns the rows.', { rows: some(object({ id: text, values: rowValues })) }, changes],
  ['row.remove', 'Remove rows with everything below them.', { ids: some(text) }, changes],
  ['row.move', 'Move rows, with everything below them, before or after another row, or into it as the first or last one.',
    { ids: some(text), targetId: text, position: oneOf('before', 'after', 'first', 'last') }, changes],
  ['row.indent', 'Put rows one level deeper: at the end of the row before them, when that one can hold rows. Others stay where they are. Returns the ids of those that moved.', { ids: some(text) }, changes],
  ['row.outdent', 'Put rows one level higher: right after the row they are in. Returns the ids of those that moved.', { ids: some(text) }, changes],
  ['row.setMeasurementLines', 'Set the measurement lines of an item: count × length × width × height, where an empty one does not count. A text is a calculation such as "=10*3.5". The quantity of the item becomes their sum, and resources that had the same quantity follow. Takes the place of a link to another source. An empty list removes the lines and keeps the quantity.',
    { id: text, lines: list(object({
      id: about(text, 'Of a line that is there already (row.get): what you do not give stays as it is.'), description: text,
      ...Object.fromEntries(['count', 'length', 'width', 'height'].map(cell => [cell, { type: ['number', 'string', 'null'] }])),
    }, [])), }, changes],
  ['row.show', 'Go to a row in the grid: open what it is in and select it.', id, screen],
  ['row.setArticle', 'Let a resource take the code, description, unit, kind and price of an article from library.search. priceUpdate.preview compares the price from then on. Its quantity stays.', { id: text, articleId: text }, changes],
  ['row.setCollapsed', 'Close (on) or open a row.', { id: text, ...on }, screen],
  ['row.setMeasurementLinesCollapsed', 'Close (on) or open the measurement lines of an item, or without id of all items.', { id: optional(text), ...on }, screen],
  ['row.collapseTo', 'Show the estimate down to a level and close what is below it.', { level: oneOf('chapter', 'paragraph', 'item', 'controlItem', 'all') }, screen],
  ['row.getSelection', 'The rows that are selected in the grid.', {}],

  // Markups, VAT and rounding
  ['markup.list', 'The markups in the order they are calculated in, such as overheads, profit and risk, then VAT and rounding: id, kind, description, percentage, base and amount. Indirect costs that are lines in the items come separately; the direct costs hold them already.', {}],
  ['markup.add', 'Add a markup below the others. Look at markup.list first: a new estimate already has overheads, profit and risk, and markup.set changes these. In an estimate without any markup, VAT or rounding row, the VAT and rounding rows are added with it.',
    { description: name, percentage: optional(number), inCostPrice: optional(about(yes, 'Part of the cost price, and calculated over the direct costs. Only when the estimate has overheads.')) }, changes],
  ['markup.set', 'Change a markup, such as overheads, profit or risk, or a VAT row.',
    { id: text, values: fields({ description: name, percentage: number, base: about(oneOf('runningTotal', 'directCosts'), 'What the percentage is over: everything above it, or only the direct costs. Overheads on subcontracting count only that, and general overheads, guarantees and preparation only labour, material and equipment. Markups only.'),
      vatBase: about(emptyNumber, 'Low VAT only: the amount it is over. Empty: it follows from the rows with vatRate low.') }) }, changes],
  ['markup.setRounding', 'Round the total without VAT: to a step (such as 10, or 0 for no rounding), by a fixed amount, or so that the total is exactly a target. Give one of the three; it replaces the others.',
    { step: optional({ type: 'number', minimum: 0 }), fixedAmount: optional(number), targetAmount: optional({ type: 'number', minimum: 0 }) }, changes],
  ['markup.remove', 'Remove a markup. VAT and rounding stay.', id, changes],
  ['markup.setIndirectCosts', 'Give every item this percentage of indirect costs, as a line in the item (costes indirectos, as in Spain and Mexico). 0 removes the lines.', { percentage: { type: 'number', minimum: 0 } }, changes],
  ['markup.move', 'Move a markup before or after another one. Each markup counts those above it, unless its base is directCosts.', { id: text, targetId: text, position: oneOf('before', 'after') }, changes],

  // The project as a whole
  ['project.summary', 'Read the project data, labour rates, the amount per chapter, the direct costs, the markups and the total with and without VAT. With variants: of the one on the screen.', {}],
  ['project.set', 'Fill in the project data: name of the estimate, client, project number, author, currency and more.',
    { values: fields({ estimateName: name, description: text, status: oneOf('draft', 'final', 'revised'), kind: oneOf('budget', 'estimate', 'tender'),
      currency: about({ type: 'string', pattern: '^[A-Z]{3}$' }, 'Such as EUR. Prices are not converted.'), projectName: text, projectNumber: text, client: text, author: text,
      reportDate: about({ type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, 'YYYY-MM-DD.'),
      measurementDecimals: about({ type: 'integer', minimum: 0, maximum: 6 }, 'Decimals of a measurement line; quantities are calculated again.') }) }, changes],
  ['project.setContract', 'Fill in the contract, for settlement during construction. Amounts are without VAT.',
    { values: fields({ contractor: text, contractNumber: text, contractDate: about({ type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, 'YYYY-MM-DD.'), contractSum: about({ type: ['number', 'null'], minimum: 0 }, 'null: the total of the estimate.'),
      retentionPercentage: between(0, 100), advancePayment: { type: 'number', minimum: 0 } }) }, changes],

  // Billing during construction
  ['term.list', 'The terms the client is billed in during construction, in order: id, number, period, whether it is locked, the value of the work and what is to pay. project.setContract has the contract sum, retention and advance.', {}],
  ['term.get', 'Read one term: its payment certificate and, per item, the quantity in the contract, in earlier terms, in this term and to date. Amounts are without VAT unless the name says otherwise.', { id: text, ...paged }],
  ['term.add', 'Add a term after the others. Without a period it starts the day after the last one and ends today. The first term lays the contract down: items count with their quantity and price of that moment from then on.',
    { description: optional(text), periodStart: optional(day), periodEnd: optional(day) }, changes],
  ['term.set', 'Change the name or the period of a term. A locked term cannot change.',
    { id: text, values: fields({ description: text, periodStart: emptyDay, periodEnd: emptyDay }) }, changes],
  ['term.fill', 'Fill in how much of items was carried out in this term, not to date. All of them or, when one is wrong, none. Refused for a locked term, and for an item that is measured in lines there.',
    { id: text, quantities: some(object({ itemId: text, quantity: about(number, 'In the unit of the item; 0 takes it out.') })) }, changes],
  ['term.remove', 'Remove a term with everything filled in for it. A locked term stays.', id, changes],
  ['project.setCountry', 'Choose the country, with its currency, tax, markups and price library; new estimates start with it too. Prices are not converted. Tax rates and captions that a person changed stay, unless asked otherwise; markups that a person changed always stay.',
    { country: about(text, 'ISO code of two letters, or empty for none.'), replaceOwnValues: optional(yes), replaceOwnCaptions: optional(yes) }, changes],
  ['project.setLabourRates', 'Set the hourly rates of rate groups. Groups you leave out keep their rate.', { labourRates: fields(Object.fromEntries(RATE_GROUPS.map(group => [group, { type: 'number', minimum: 0 }]))) }, changes],
  ['project.scalePrices', 'Multiply all prices and hourly rates, such as by 1.1 for 10 % more. Markup percentages stay.', { factor: { type: 'number', exclusiveMinimum: 0 } }, changes],
  ['project.recalculate', 'Calculate everything again and read the new totals.', {}, changes],
  ['hours.setTotal', 'Scale the norms of all labour so that it takes this many hours together. With variants: only the one on the screen. Hours that were typed as a quantity do not scale, and there has to be labour with a norm.', { hours: { type: 'number', exclusiveMinimum: 0 } }, changes],
  ['hours.setGroupTotal', 'The same for the labour of one rate group.', { labourRateGroup: oneOf(...RATE_GROUPS), hours: { type: 'number', exclusiveMinimum: 0 } }, changes],
  ['hours.setChapterTotal', 'The same for the labour in one chapter.', { chapterId: text, hours: { type: 'number', exclusiveMinimum: 0 } }, changes],
  ['company.get', 'Read your own company details in this estimate.', {}],
  ['company.set', 'Fill in your own company details in this estimate; reports print them.',
    { values: fields({ name: text, postalAddress: text, postalCode: text, postalCity: text, visitAddress: text, visitCity: text, phone: text, fax: text, email: text }) }, changes],

  // Variants, marked changes and versions
  ['variant.list', 'The variants of the estimate, which one is on the screen and whether variants are on.', {}],
  ['variant.setEnabled', 'Turn variants on or off. Off keeps them, and shows and counts all rows.', on, changes],
  ['variant.add', 'Add a variant, on top of another one: it counts the rows of that one and its own (variant.assignRows). For this instead of that, make two variants and put each in its own. Returns the id. Variants have to be on.', { name, parentId: optional(about(text, 'Without it the main variant.')) }, changes],
  ['variant.addOptionSet', 'Add a choice in one step: a variant with this name, and on top of it a variant for every option. Turns variants on when they are off. When another variant already has the name it gets a number behind it. Returns the name and the ids.', { name, options: some(name) }, changes],
  ['variant.rename', 'Rename a variant.', { id: text, name }, changes],
  ['variant.remove', 'Remove a variant and the variants on top of it. Their rows go to the variant below.', id, changes],
  ['variant.incorporate', 'Make an option final: its rows, and those of the choice it is in, go to the main variant, and the other options of that choice are removed with their rows. Not for a variant with options on top of it: add one of those. A variant directly on main leaves the other variants alone.', id, changes],
  ['variant.activate', 'Show and count one variant with what is below it; without id all rows of all variants together.', { id: optional(text) }, changes],
  ['variant.assignRows', 'Put rows, with everything below them, in a variant. "main" puts them in all variants.', { variantId: text, rowIds: some(text) }, changes],
  ['changes.setTracking', 'Mark changed cells from now on; off stops and clears the marks.', on, changes],
  ['changes.clear', 'Clear the marks and go on marking.', {}, changes],
  ['changes.setDisplay', 'Mark the whole row or only the cell.', { mode: oneOf('row', 'cell') }, changes],
  ['changes.setInReport', 'Show the marks in reports, or not.', on, changes],
  ['version.list', 'The versions that were kept: id, name, date, kind, note and total.', {}],
  ['version.add', 'Keep the estimate as it is now as a version. Returns the id.', { name, kind: optional(about(oneOf('draft', 'sent', 'final', 'changed'), 'Without it draft.')), note: optional(text) }, changes],
  ['version.remove', 'Remove a kept version.', id, changes],
  ['version.compare', 'What changed in the rows since a version, or up to another version: added, removed, and changes of what a person fills in. With variants: of the one on the screen.', { fromId: text, toId: optional(text) }],

  // Spreadsheets
  ['sheet.list', 'The spreadsheets of the estimate: id, name and size.', {}],
  ['sheet.get', 'Read a spreadsheet with its cells: what was typed, with a decimal point, and for a number or formula the result (null: it cannot be calculated).', id],
  ['sheet.add', 'Add a spreadsheet of 10 columns and 50 rows. Returns the id.', { name: optional(name) }, changes],
  ['sheet.rename', 'Rename a spreadsheet.', { id: text, name }, changes],
  ['sheet.remove', 'Remove a spreadsheet. Rows that take their quantity from it keep the number they have; review.list shows them. sheet.undo with the same id brings it back.', id, changes],
  ['sheet.show', 'Show a spreadsheet; view.showTab goes back to the grid.', id, screen],
  ['sheet.setCells', 'Type in cells, such as {"A1": "Wall", "B1": "2.5", "B2": "=B1*3", "B3": "=SUM(B1:B2)"}. A number has a decimal point. An empty text clears a cell. Returns the cells as sheet.get does.',
    { id: text, cells: { type: 'object', additionalProperties: { type: ['string', 'number'] }, minProperties: 1 } }, changes],
  ['sheet.format', 'Set the looks of cells, such as ["A1", "B1"].',
    { id: text, cells: some(text), values: fields({ bold: yes, italic: yes, align: oneOf('left', 'center', 'right'), numberFormat: about(oneOf('auto', 'number', 'currency', 'percentage'), 'percentage shows 0.21 as 21 %.'), decimals: { type: 'integer', minimum: 0, maximum: 10 }, fontSize: between(4, 72) }) }, changes],
  ['sheet.setBorders', 'Set the borders of cells.', { id: text, cells: some(text), borders: oneOf('none', 'all', 'outer', 'thickOuter', 'inner', 'top', 'bottom') }, changes],
  ['sheet.setRowColor', 'Colour a row; without color none.', { id: text, row: about(page, 'As in the cell names: the first is 1.'), color: optional(about({ type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, 'Such as #ffeeaa.')) }, changes],
  ['sheet.setColumnWidth', 'Set the width of a column in pixels.', { id: text, column: about(text, 'Such as A.'), width: between(40, 2000) }, changes],
  ['sheet.setZoom', 'Zoom a spreadsheet, in percent.', { id: text, zoom: between(50, 200) }, screen],
  ['sheet.undo', 'Take the last change in a spreadsheet back, or its removal.', id, changes],
  ['sheet.redo', 'Do the change in a spreadsheet again.', id, changes],

  // Codes, prices and libraries
  ['code.list', 'Codes to choose from, built in and your own.', { scheme: optional(oneOf('stabu', 'nlsfb')), search: optional(text), limit: optional({ type: 'integer', minimum: 1, maximum: 500 }) }],
  ['code.add', 'Add a code of your own, or change its description.', { scheme: oneOf('stabu', 'nlsfb'), code: name, description: text }, changes],
  ['code.remove', 'Remove a code of your own.', { scheme: oneOf('stabu', 'nlsfb'), code: name }, changes],
  ['library.list', 'Your own price libraries, the built-in countries and what this estimate uses.', {}],
  ['library.search', 'Find articles with their price in the libraries that this estimate uses. row.setArticle puts one in the estimate.', { search: optional(about(text, 'Words in the description, code or category.')), ...paged }],
  ['library.import', 'Keep a price list as your own library on this computer. Prices in the estimate stay; library.select lets the estimate use it. Give content for text, or dataBase64 for Excel and BC3.',
    { fileName: about(name, 'With the extension.'), content: optional(about(text, 'JSON, CSV, BMEcat, ZSX or other XML.')), dataBase64: optional(base64),
      columnMapping: optional(about(list(oneOf('ignore', 'code', 'description', 'unit', 'price', 'priceQuantity', 'resourceKind', 'category', 'priceDate', 'source', 'currency', 'vatBasis')), 'What each column holds. priceQuantity is how many units the price is for, such as 100.')),
      libraryId: optional(about(text, 'An own library to update, so that rows stay linked to it.')), replace: optional(about(yes, 'Needed to replace a library.')) }, changes],
  ['library.select', 'Choose the libraries for this estimate, in order; this replaces the choice there was. Or choose the country of the built-in one. Prices in the estimate stay.',
    { libraryIds: optional(about(list(text), 'Ids from library.list; "country" is the built-in library.')), priceCountry: optional(about(text, 'ISO code of two letters, or INT for the English library, which has no prices.')) }, changes],
  ['library.rename', 'Rename an own library.', { id: text, name }, changes],
  ['library.remove', 'Remove an own library from this computer. Rows keep their prices.', id, changes],
  ['library.setPrice', 'Give an article a price of your own, or change it, in the currency of the estimate. It stays on this computer for all estimates, also when the library is updated. Rows keep their prices; priceUpdate.preview offers the new one.',
    { articleId: about(text, 'From library.search.'), price: optional(about({ type: 'number', minimum: 0 }, 'Per unit. Without it, or with null, the article goes back to the price of the library.')) }, changes],
  ['library.addArticle', 'Add an article of your own, on this computer. It comes in the own library own-articles, which this estimate then uses. row.setArticle puts it in the estimate.',
    { code: optional(text), description: name, resourceKind: oneOf('labour', 'material', 'equipment', 'subcontractor', 'other'), unit: name, price: optional(about({ type: 'number', minimum: 0 }, 'Per unit, in the currency of the estimate.')) }, changes],
  ['priceUpdate.preview', 'Compare the prices of rows with an article (row.setArticle) with the libraries, or with a catalogue you give, and read what would change. Nothing changes yet. Only rows with status changed can be applied. Returns a proposalId.',
    { catalogue: optional(about(object({ id: about(text, 'The id of the library that the rows are linked to.'), version: text, currency: text,
      articles: list(object({ id: text, code: text, description: text, unit: text, price: { type: 'number', minimum: 0 }, priceDate: text, category: text }, ['id', 'unit', 'price'])) }, ['id', 'currency', 'articles']), 'New prices, instead of those in the libraries.')), ...paged }],
  ['priceUpdate.apply', 'Take over the new prices of a preview for these rows.', { proposalId: text, rowIds: some(text) }, changes],
  ['priceUpdate.discard', 'Drop a preview.', { proposalId: text }],
  ['resourcePrice.list', 'The resources with their price, every one once: rows of the same kind, code, description, unit and price count together, with the total quantity. With variants: only the one on the screen. Not in it: rows with only a wage and no price, percentages over the rows above, and the own price of an item. A wage next to the price is not part of it.',
    { search: optional(about(text, 'Words in the code or description.')), ...paged }],
  ['resourcePrice.set', 'Give resources another price in all their rows at once. Only rows that still have the price of resourcePrice.list change; the id says which. A price from a library becomes a price of your own.',
    { changes: optional(some(object({ id: about(text, 'From resourcePrice.list. It changes with the price.'), price: number, rowIds: about(some(text), 'Only these rows of the resource. Those that changed meanwhile come back as skippedRowIds.') }, ['id', 'price']))), otherPricesFactor: optional(about({ type: 'number', exclusiveMinimum: 0 }, 'Multiply what is not in the list by this: hourly wages and prices on items, such as 1.05 for 5 % more.')), wages: optional(about(yes, 'false: otherPricesFactor leaves the hourly wages as they are.')) }, changes],

  // Quantities, drawings and models
  ['quantity.getSource', 'Where the quantity of a row comes from.', { rowId: text }],
  ['quantity.showSource', 'Go to the drawing, cell or model behind a quantity. Not for Excel files.', { rowId: text, index: optional(about(whole, 'For a sum of measurements on drawings: which one, the first is 0.')) }, screen],
  ['quantity.linkMeasurement', 'Let a row take its quantity and unit from a measurement on a drawing. Not for a row with measurement lines.', { rowId: text, drawingId: text, measurementId: text }, changes],
  ['quantity.linkCell', 'Let a row take its quantity from a cell of a spreadsheet and stay linked to it. review.list shows when the cell has another value later; linking again takes it over. Not for a row with measurement lines.', { rowId: text, sheetId: text, cell: about(text, 'Such as B3.') }, changes],
  ['quantity.previewUpdate', 'Compare the quantities of items with a list from CAD or another program, matched by code, and read what would change. Nothing changes yet. Only rows with status changed can be applied. A code that is there twice, another unit or an item that takes its quantity from a drawing, cell or measurement lines is reported. ownLineQuantities: resources below it keep a quantity of their own. estimateTotal is without tax. Returns a proposalId.',
    { rows: some(object({ code: text, quantity: number, unit: about(text, 'Such as st, m or m²; without it the unit is not compared.') }, ['code', 'quantity'])), ...paged }],
  ['quantity.applyUpdate', 'Take over the new quantities of a preview for these rows. Prices stay; resources with the same quantity as their item go along.', { proposalId: text, rowIds: some(text) }, changes],
  ['quantity.unlink', 'Cut the link between a row and the source of its quantity. The quantity stays.', { rowId: text }, changes],
  ['drawing.list', 'The drawings of the estimate with their scale and measurements.', {}],
  ['drawing.add', 'Add a PDF or DXF drawing to the estimate. A DXF has one page. Returns the id.', { fileName: name, dataBase64: base64 }, changes],
  ['drawing.show', 'Show a drawing.', { id: text, page: optional(page) }, screen],
  ['drawing.remove', 'Remove a drawing. A row linked to one of its measurements keeps its quantity; a row linked to a sum is calculated again.', id, changes],
  ['drawing.calibrate', 'Set the scale of a page: two points and the real distance between them. Measurements on that page are calculated again, except counts and those of Open PDF Studio.', { id: text, page, points: about(list(object({ x: number, y: number }), { minItems: 2, maxItems: 2 }), 'In PDF points from the top left of the page.'), meters: { type: 'number', exclusiveMinimum: 0 } }, changes],
  ['drawing.measure', 'Measure a length (m) or an area (m²) on a page that has a scale, or count things (st): one point for each, no scale needed. Returns the measurement with its id.', { id: text, page, kind: oneOf('length', 'area', 'count'), points: about(points, 'In PDF points from the top left of the page.'), name: optional(name) }, changes],
  ['drawing.removeMeasurement', 'Remove a measurement. A row linked to it keeps its quantity; a row linked to a sum is calculated again.', { id: text, measurementId: text }, changes],
  ['drawing.importMeasurements', 'Take over the measurements that Open PDF Studio exported for this drawing. They replace those of an earlier export.',
    { id: text, export: { type: 'object' }, allowUnverifiedSource: optional(about(yes, 'Accept an old export that does not say which drawing it is from.')) }, changes],
  ['drawing.compare', 'What changed in the scale and measurements between two versions of a drawing.', { fromId: text, toId: text }],
  ['model.add', 'Load an IFC model into the estimate.', { fileName: name, dataBase64: base64 }, changes],
  ['model.list', 'The models of the estimate.', {}],
  ['model.listElements', 'Elements of a model with their quantities, such as walls with their area.', { modelId: optional(about(text, 'Without it the model that is open.')), search: optional(about(text, 'In the name or type.')), ...paged }],
  ['viewer.select', 'Select elements in the 3D view, by id or by search. The model has to be loaded with model.add since the app started, also for the other viewer commands.', { elementIds: optional(elements), search: optional(about(text, 'Every element with this in the name or type.')) }, screen],
  ['viewer.getSelection', 'The selected elements.', {}, screen],
  ['viewer.setIsolated', 'Show only the selected elements (on), or everything again.', on, screen],
  ['model.takeoff', 'Add up a quantity of elements; with rowId the row takes the outcome over and stays linked (not a row with measurement lines).',
    { quantity: about(name, 'A name from model.listElements, or count to count them.'), modelId: optional(text), elementIds: optional(about(elements, 'Without it the selection.')), rowId: optional(text) }, changes],
  ['viewer.fit', 'Fit the model in the 3D view.', {}, screen],
  ['modelUpdate.preview', 'Compare two versions of a model and read which elements differ and which linked quantities would change. Nothing changes yet. Only rows with status changed can be applied. Returns a proposalId; limit and offset go for the rows and for the elements.', { fromId: text, toId: text, ...paged }],
  ['modelUpdate.apply', 'Take over the new quantities of a preview for these rows.', { proposalId: text, rowIds: some(text) }, changes],
  ['modelUpdate.discard', 'Drop a preview.', { proposalId: text }],
  ['review.list', 'Check the estimate: rows without a price, quantities whose source is gone or changed, and units that differ from their source.', { category: optional(REVIEWS), ...paged }],
  ['review.show', 'Open the checks on the screen.', { category: optional(REVIEWS) }, screen],

  // Reports and the screen
  ['report.show', 'Show a report on the screen. Only the desktop app draws it; elsewhere the person prints it with File > Print.', { report: REPORTS }, screen],
  ['report.savePdf', 'Save a report as PDF. What you leave out is as on the screen. The path ends in .pdf.',
    { path, report: optional(REPORTS), pageSize: optional(PAPER), pageOrientation: optional(ORIENTATION), overwrite }, { changes: true, desktopOnly: true }],
  ['report.setPage', 'Choose the paper for reports.', { pageSize: optional(PAPER), pageOrientation: optional(ORIENTATION) }, screen],
  ['report.setQuantities', 'Show quantities in reports, or not.', on, screen],
  ['view.showTab', 'Go to a part of the app. sheet.show opens a spreadsheet, report.show a report.', { tab: oneOf('grid', 'hoursAndMarkups', 'review', 'report', 'drawings', 'model') }, screen],
  ['view.setGrid', 'Choose the columns of the grid: ui1 and ui2 are the two full views, simple the short one.', { grid: oneOf('ui1', 'ui2', 'simple') }, screen],
  ['view.setPanel', 'Show a panel next to the grid, or not: project on the left, properties on the right.', { panel: oneOf('project', 'properties'), ...on }, screen],
  ['view.setGridZoom', 'Zoom the grid, in percent.', { zoom: between(50, 200) }, screen],
  ['view.setZoom', 'Zoom the whole app, in percent.', { zoom: between(50, 200) }, screen],
  ['view.zoomIn', 'Make the whole app one step larger.', {}, screen],
  ['view.zoomOut', 'Make the whole app one step smaller.', {}, screen],
  ['view.openDialog', 'Open a window. Not while another one is open: the person may be working in it.', { dialog: oneOf('priceUpdates', 'revisions', 'costRecipe', 'resourcePrices') }, screen],
  ['view.closeDialog', 'Close one of the windows of view.openDialog. What was filled in there and not applied is gone.', {}, screen],
  ['workspace.listLayouts', 'The layouts of the screen, built in and your own.', {}],
  ['workspace.applyLayout', 'Use a layout.', id, screen],
  ['workspace.saveLayout', 'Keep the screen as it is now as a layout, or replace one of your own. Returns the id.', { name, id: optional(text) }, { ...changes, ...screen }],
  ['workspace.removeLayout', 'Remove a layout of your own.', id, { ...changes, ...screen }],
  ['workspace.openSecondScreen', 'Open a second window to read drawings and where quantities come from.', {}, { needsApp: true, desktopOnly: true }],
  ['settings.get', 'Read the settings of the app.', {}],
  ['settings.set', 'Change settings of the app. Returns all of them as they are now.',
    { values: fields({ language: about(name, 'Code such as nl or en, or auto.'), reportLanguage: about(name, 'The same for reports; auto follows the app.'), numberNotation: oneOf('auto', 'nl-NL', 'en-US'),
      showSumBar: about(yes, 'The sum of the selected line, below the grid.'), expandGridTotals: about(yes, 'The markups below the grid.') }) }, changes],
];

const INTERNAL = 'keeps the store right while another command runs; nothing a person does';
const INPUT = 'typing or pointing, not a button';
const SAME = 'the same as ';
const DEAD = 'nothing reads it any more; it would report success and do nothing';
const QUOTE = 'comes with the quotation commands';
const LATER = 'comes with the buttons (step 3), when its shape is known';
const EXECUTION = 'comes with the commands for billing during construction';
const FILES = 'comes with the commands for files in the cloud';
/**
 * Actions of the store that no command uses, and why. A test fails when an action is in neither place, so whoever adds
 * something to the app decides about its command.
 */
export const leftOut = {
  setItems: INTERNAL, setOfferte: INTERNAL, setSubSheets: INTERNAL, setSnapshots: INTERNAL, setSettings: INTERNAL, resetSchedule: INTERNAL,
  pushSpreadsheetSnapshot: INTERNAL, clearSpreadsheetHistory: INTERNAL, setPdfMeasurements: INTERNAL, setIfcQuantities: INTERNAL,
  setResourceLibrary: INTERNAL, accountsLoadUser: INTERNAL, accountsLoadCredits: INTERNAL, updateChatMessage: INTERNAL, clearClipboard: INTERNAL, loadLibraryFromJson: INTERNAL,
  setScrollTop: INPUT, setViewportHeight: INPUT, setColumnWidth: INPUT, setLeftPanelWidth: INPUT, setRightPanelWidth: INPUT, setIfcSplitPercent: INPUT, setContextMenuPos: INPUT,
  setActiveCell: INPUT, setActiveCellExtend: INPUT, setCellSelection: INPUT, setSelectionRange: INPUT, selectColumn: INPUT, clearSelectedColumns: INPUT, clearSelection: INPUT,
  setPdfZoom: INPUT, setPdfTool: INPUT, startEditing: INPUT, stopEditing: INPUT, setEditValue: INPUT,
  appendChatMessage: 'typing in the chat; it spends credit of the person', accountsAiComplete: 'typing in the chat; it spends credit of the person', clearChat: LATER, toggleChatPanel: 'an assistant does not open itself, and the site brings its own',
  addItem: SAME + 'row.add', addChapter: SAME + 'row.add', addBewakingspost: SAME + 'row.add', addRegel: SAME + 'row.add', addTekstregel: SAME + 'row.add', addWitregel: SAME + 'row.add',
  insertRegelBelow: SAME + 'row.add', outdentItem: SAME + 'row.outdent', toggleAllBewakingspostenCollapsed: SAME + 'row.collapseTo',
  deleteItem: SAME + 'row.remove', updateItem: SAME + 'row.set', updateItems: SAME + 'row.setMany', setSubSheetCell: SAME + 'sheet.setCells', setSubSheetCellBorders: SAME + 'sheet.setBorders',
  toggleSubSheetCellBold: SAME + 'sheet.format', toggleSubSheetCellItalic: SAME + 'sheet.format', setSubSheetCellAlign: SAME + 'sheet.format', setSubSheetCellFormat: SAME + 'sheet.format',
  setSubSheetCellDecimals: SAME + 'sheet.format', setSubSheetCellFontSize: SAME + 'sheet.format', getSubSheet: SAME + 'sheet.get', setSubSheetCellValues: SAME + 'sheet.setCells', getDiffsWithCurrent: SAME + 'version.compare', getDiffsBetween: SAME + 'version.compare',
  getVisibleItems: SAME + 'row.list', getGridRows: SAME + 'row.list', canUndo: 'edit.undo says when there is nothing', canRedo: 'edit.redo says when there is nothing',
  setSelectedSnapshot: 'no screen uses it', addProjectProperty: LATER, updateProjectProperty: LATER, removeProjectProperty: LATER, openReviewItem: SAME + 'row.show',
  toggleHoeveelheid: LATER, toggleSoort: LATER, setColumnHidden: LATER, toggleColumnHidden: LATER, showAllColumns: LATER, resetColumnWidths: LATER, setTheme: 'the theme that is kept is another one (App.tsx); the command comes when these are one', setReportMode: DEAD,
  setReportTermId: EXECUTION, setReportProgressAtContract: EXECUTION, setReportOrderSupplier: LATER, setReportOrderPrices: LATER,
  toggleSplitView: LATER, setSplitDocumentId: LATER, showQuantityOrigin: LATER, setReviewIssue: LATER, openResourcePicker: LATER, closeResourcePicker: LATER, setPdfPage: SAME + 'drawing.show',
  toggleIncludeCover: 'has no button', toggleIncludeSummary: 'has no button',
  accountsSignIn: LATER, accountsSignOut: LATER, cloudRefresh: FILES, cloudDownload: FILES, cloudUploadCurrent: FILES, cloudDelete: FILES,
  ...Object.fromEntries(['setOfferteType', 'setOfferteField', 'setGeadresseerde', 'setProjectInfo', 'addSection', 'updateSection', 'removeSection', 'moveSectionUp', 'moveSectionDown', 'setActiveSectionId',
    'addSectionItem', 'updateSectionItem', 'removeSectionItem', 'linkSectionItemToCostItem', 'unlinkSectionItemFromCostItem', 'addProperty', 'updateProperty', 'removeProperty', 'addLayer', 'updateLayer',
    'removeLayer', 'moveLayerUp', 'moveLayerDown', 'addImage', 'updateImage', 'removeImage', 'addSubItem', 'updateSubItem', 'removeSubItem', 'addBetalingsTermijn', 'updateBetalingsTermijn',
    'removeBetalingsTermijn', 'addGarantie', 'updateGarantie', 'removeGarantie', 'setOndertekening', 'updateOndertekenaar', 'resetOfferte'].map(action => [action, QUOTE])),
  ...Object.fromEntries(['setOfferteSettings', 'toggleOffertePost', 'selectAllOffertePosts', 'deselectAllOffertePosts', 'setPostOverride', 'initOfferteFromItems'].map(action => [action, DEAD])),
  ...Object.fromEntries(['registerExtension', 'unregisterExtension', 'setExtensionStatus', 'removeExtensionRibbonButton', 'removeExtensionBackstagePanel', 'removeExtensionImporter', 'removeAllExtensionUI',
    'setCatalog', 'setCatalogLoading', 'setCatalogError'].map(action => [action, 'installing foreign code is for the person'])),
};
