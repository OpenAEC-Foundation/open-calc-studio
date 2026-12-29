# Commands

What Open Calc Studio does is a command with a fixed name (#236). An AI assistant finds them with `calc_command_search`
and runs them with `calc_command_run`; in the code it is `execute(id, params)` in `src/commands/execute.ts`. Names of
commands, parameters and values do not change any more once they are released.

The released `calc_command_list` remains available with its original response and parameter-name search.

A `?` means that a parameter may be left out. `calc_command_search` gives the full parameters with their explanation.
Made by `npm run generate:commands` from `scripts/commands/definitions.mjs`; do not edit this page.

## document

| Command | Parameters | What |
|---|---|---|
| `document.inspect` |  | Start here: what the estimate in front is. Its file and whether there are unsaved changes, the totals, how many rows, spreadsheets, drawings, models, variants and versions it has, and what is on the screen. project.summary, row.list and the other list commands read the rest. |

## file

| Command | Parameters | What |
|---|---|---|
| `file.list` |  | The open estimates: id, name, path and whether there are unsaved changes. |
| `file.new` | name?, templateId? | Open a new estimate in its own tab, with this name. It starts with the usual markups, VAT and rounding already filled in (markup.list has them), and has no file until file.save. With templateId it starts with the rows, prices, markups and rates of that template. |
| `file.open` | path | Open a file from this computer in its own tab: an estimate (.ifcCalc, .ifcx, .ocs) or one of another program (.xlsx, .bc3, .x83, .rsx and more). One that is open already comes to the front. Not for a drawing (drawing.add), a building model (model.add) or a price list (library.import). |
| `file.save` | path?, overwrite? | Save the estimate in its own file. With path in another file, which is its file from then on: .ifcx, or .ifcCalc. merged in the answer: someone else changed the estimate in that .ifcx file too; both are saved and shown, and changes names the rows. file.export writes a copy, and other formats. |
| `file.activate` | id | Bring an open estimate to the front. All other commands work on the one in front. |
| `file.close` | id, discard? | Close an estimate. With unsaved changes it is refused, unless discard is true; file.save saves it first. |
| `file.import` | fileName, dataBase64, format? | Open an estimate from the bytes of a file, in a new tab; file.open takes a path. format is only needed when the extension does not say it, such as CUF in an .xml. For a price list use library.import. |
| `file.export` | path, format, overwrite? | Write a copy of the estimate to a file: native (its own format, or IFCX when the path ends in .ifcx), ifc (cost structure) or for another program. excel is the estimate in the report language, with formulas; tenderSchedule is the Dutch one. wpcalc needs the Windows Access driver. |

## template

| Command | Parameters | What |
|---|---|---|
| `template.list` |  | The templates to start an estimate from: those saved on this computer, and those of the app (builtIn). file.new with templateId starts from one. |
| `template.save` | name, keepQuantities?, overwrite? | Keep the estimate in front as a template on this computer: its rows, texts, prices, norms, markups, rates and variants. Project data, client, company, contract, quotation, spreadsheets, versions, history and links to drawings, models and files stay out. The estimate does not change. |
| `template.rename` | id, name | Give a template on this computer another name. |
| `template.remove` | id | Remove a template from this computer. Estimates that were made from it stay as they are. There is no undo. |

## edit

| Command | Parameters | What |
|---|---|---|
| `edit.undo` |  | Take the last change of the rows back. Labour rates, currency and variants go with it, and making, changing or removing one measurement on a drawing. Project text, a drawing itself, its scale, imported measurements and spreadsheets do not (sheet.undo). |
| `edit.redo` |  | Do the change again that edit.undo took back. |
| `edit.copy` | ids | Copy rows, with everything below them, for edit.paste. They go to the clipboard of the app, in place of what the person had there, not to the one of the computer. |
| `edit.cut` | ids | Cut rows, with everything below them: edit.paste moves them, also to another estimate. They stay where they are until then. |
| `edit.paste` | atId? | Paste the rows of edit.copy or edit.cut at the nearest place where they can be: after a row, or in it. Returns the ids. |

## row

| Command | Parameters | What |
|---|---|---|
| `row.list` | parentId?, kind?, search?, limit?, offset? | Read rows of the estimate, in order: chapters, items, resources and text. markup.list has the markups. With variants also the rows that are not on the screen (variantId). Amounts are without VAT. |
| `row.get` | id | Read one row with everything in it, also its notes and measurement lines. |
| `row.add` | rows, parentId?, afterId?, beforeId? | Add rows, with everything below them, in one step. An item is a line of the estimate with a quantity, a unit and a price (begrotingspost). A resource is the labour, material or equipment that an item is made of. A controlItem (bewakingspost) keeps resources together inside an item. A chapter holds chapters or items, an item holds resources and control items; text and blankLine go in any of these. Returns the ids and totals in the same shape. |
| `row.set` | id, values | Fill in fields of a row; the others stay. Returns the row. |
| `row.setMany` | rows | Fill in fields of several rows at once: all of them or, when one is wrong, none. Returns the rows. |
| `row.remove` | ids | Remove rows with everything below them. |
| `row.move` | ids, targetId, position | Move rows, with everything below them, before or after another row, or into it as the first or last one. |
| `row.indent` | ids | Put rows one level deeper: at the end of the row before them, when that one can hold rows. Others stay where they are. Returns the ids of those that moved. |
| `row.outdent` | ids | Put rows one level higher: right after the row they are in. Returns the ids of those that moved. |
| `row.setMeasurementLines` | id, lines | Set the measurement lines of an item: count × length × width × height, where an empty one does not count. A text is a calculation such as "=10*3.5". The quantity of the item becomes their sum, and resources that had the same quantity follow. Takes the place of a link to another source. An empty list removes the lines and keeps the quantity. |
| `row.show` | id | Go to a row in the grid: open what it is in and select it. |
| `row.setArticle` | id, articleId | Let a resource take the code, description, unit, kind and price of an article from library.search. priceUpdate.preview compares the price from then on. Its quantity stays. |
| `row.setCollapsed` | id, on | Close (on) or open a row. |
| `row.setMeasurementLinesCollapsed` | id?, on | Close (on) or open the measurement lines of an item, or without id of all items. |
| `row.collapseTo` | level | Show the estimate down to a level and close what is below it. |
| `row.getSelection` |  | The rows that are selected in the grid. |

## markup

| Command | Parameters | What |
|---|---|---|
| `markup.list` |  | The markups in the order they are calculated in, such as overheads, profit and risk, then VAT and rounding: id, kind, description, percentage, base and amount. Indirect costs that are lines in the items come separately; the direct costs hold them already. |
| `markup.add` | description, percentage?, inCostPrice? | Add a markup below the others. Look at markup.list first: a new estimate already has overheads, profit and risk, and markup.set changes these. In an estimate without any markup, VAT or rounding row, the VAT and rounding rows are added with it. |
| `markup.set` | id, values | Change a markup, such as overheads, profit or risk, or a VAT row. |
| `markup.setRounding` | step?, fixedAmount?, targetAmount? | Round the total without VAT: to a step (such as 10, or 0 for no rounding), by a fixed amount, or so that the total is exactly a target. Give one of the three; it replaces the others. |
| `markup.remove` | id | Remove a markup. VAT and rounding stay. |
| `markup.setIndirectCosts` | percentage | Give every item this percentage of indirect costs, as a line in the item (costes indirectos, as in Spain and Mexico). 0 removes the lines. |
| `markup.move` | id, targetId, position | Move a markup before or after another one. Each markup counts those above it, unless its base is directCosts. |

## project

| Command | Parameters | What |
|---|---|---|
| `project.summary` |  | Read the project data, labour rates, the amount per chapter, the direct costs, the markups and the total with and without VAT. With variants: of the one on the screen. |
| `project.set` | values | Fill in the project data: name of the estimate, client, project number, author, currency and more. |
| `project.setContract` | values | Fill in the contract, for settlement during construction. Amounts are without VAT. |
| `project.setCountry` | country, replaceOwnValues?, replaceOwnCaptions? | Choose the country, with its currency, tax, markups and price library; new estimates start with it too. Prices are not converted. Tax rates and captions that a person changed stay, unless asked otherwise; markups that a person changed always stay. |
| `project.setLabourRates` | labourRates | Set the hourly rates of rate groups. Groups you leave out keep their rate. |
| `project.scalePrices` | factor | Multiply all prices and hourly rates, such as by 1.1 for 10 % more. Markup percentages stay. |
| `project.recalculate` |  | Calculate everything again and read the new totals. |

## term

| Command | Parameters | What |
|---|---|---|
| `term.list` |  | The terms the client is billed in during construction, in order: id, number, period, whether it is locked, the value of the work and what is to pay. project.setContract has the contract sum, retention and advance. |
| `term.get` | id, limit?, offset? | Read one term: its payment certificate and, per item, the quantity in the contract, in earlier terms, in this term and to date. Amounts are without VAT unless the name says otherwise. |
| `term.add` | description?, periodStart?, periodEnd? | Add a term after the others. Without a period it starts the day after the last one and ends today. The first term lays the contract down: items count with their quantity and price of that moment from then on. |
| `term.set` | id, values | Change the name or the period of a term. A locked term cannot change. |
| `term.fill` | id, quantities | Fill in how much of items was carried out in this term, not to date. All of them or, when one is wrong, none. Refused for a locked term, and for an item that is measured in lines there. |
| `term.remove` | id | Remove a term with everything filled in for it. A locked term stays. |

## hours

| Command | Parameters | What |
|---|---|---|
| `hours.setTotal` | hours | Scale the norms of all labour so that it takes this many hours together. With variants: only the one on the screen. Hours that were typed as a quantity do not scale, and there has to be labour with a norm. |
| `hours.setGroupTotal` | labourRateGroup, hours | The same for the labour of one rate group. |
| `hours.setChapterTotal` | chapterId, hours | The same for the labour in one chapter. |

## company

| Command | Parameters | What |
|---|---|---|
| `company.get` |  | Read your own company details in this estimate. |
| `company.set` | values | Fill in your own company details in this estimate; reports print them. |

## variant

| Command | Parameters | What |
|---|---|---|
| `variant.list` |  | The variants of the estimate, which one is on the screen and whether variants are on. |
| `variant.setEnabled` | on | Turn variants on or off. Off keeps them, and shows and counts all rows. |
| `variant.add` | name, parentId? | Add a variant, on top of another one: it counts the rows of that one and its own (variant.assignRows). For this instead of that, make two variants and put each in its own. Returns the id. Variants have to be on. |
| `variant.addOptionSet` | name, options | Add a choice in one step: a variant with this name, and on top of it a variant for every option. Turns variants on when they are off. When another variant already has the name it gets a number behind it. Returns the name and the ids. |
| `variant.rename` | id, name | Rename a variant. |
| `variant.remove` | id | Remove a variant and the variants on top of it. Their rows go to the variant below. |
| `variant.incorporate` | id | Make an option final: its rows, and those of the choice it is in, go to the main variant, and the other options of that choice are removed with their rows. Not for a variant with options on top of it: add one of those. A variant directly on main leaves the other variants alone. |
| `variant.activate` | id? | Show and count one variant with what is below it; without id all rows of all variants together. |
| `variant.assignRows` | variantId, rowIds | Put rows, with everything below them, in a variant. "main" puts them in all variants. |

## changes

| Command | Parameters | What |
|---|---|---|
| `changes.setTracking` | on | Mark changed cells from now on; off stops and clears the marks. |
| `changes.clear` |  | Clear the marks and go on marking. |
| `changes.setDisplay` | mode | Mark the whole row or only the cell. |
| `changes.setInReport` | on | Show the marks in reports, or not. |

## version

| Command | Parameters | What |
|---|---|---|
| `version.list` |  | The versions that were kept: id, name, date, kind, note and total. |
| `version.add` | name, kind?, note? | Keep the estimate as it is now as a version. Returns the id. |
| `version.remove` | id | Remove a kept version. |
| `version.compare` | fromId, toId? | What changed in the rows since a version, or up to another version: added, removed, and changes of what a person fills in. With variants: of the one on the screen. |

## sheet

| Command | Parameters | What |
|---|---|---|
| `sheet.list` |  | The spreadsheets of the estimate: id, name and size. |
| `sheet.get` | id | Read a spreadsheet with its cells: what was typed, with a decimal point, and for a number or formula the result (null: it cannot be calculated). |
| `sheet.add` | name? | Add a spreadsheet of 10 columns and 50 rows. Returns the id. |
| `sheet.rename` | id, name | Rename a spreadsheet. |
| `sheet.remove` | id | Remove a spreadsheet. Rows that take their quantity from it keep the number they have; review.list shows them. sheet.undo with the same id brings it back. |
| `sheet.show` | id | Show a spreadsheet; view.showTab goes back to the grid. |
| `sheet.setCells` | id, cells | Type in cells, such as {"A1": "Wall", "B1": "2.5", "B2": "=B1*3", "B3": "=SUM(B1:B2)"}. A number has a decimal point. An empty text clears a cell. Returns the cells as sheet.get does. |
| `sheet.format` | id, cells, values | Set the looks of cells, such as ["A1", "B1"]. |
| `sheet.setBorders` | id, cells, borders | Set the borders of cells. |
| `sheet.setRowColor` | id, row, color? | Colour a row; without color none. |
| `sheet.setColumnWidth` | id, column, width | Set the width of a column in pixels. |
| `sheet.setZoom` | id, zoom | Zoom a spreadsheet, in percent. |
| `sheet.undo` | id | Take the last change in a spreadsheet back, or its removal. |
| `sheet.redo` | id | Do the change in a spreadsheet again. |

## code

| Command | Parameters | What |
|---|---|---|
| `code.list` | scheme?, search?, limit? | Codes to choose from, built in and your own. |
| `code.add` | scheme, code, description | Add a code of your own, or change its description. |
| `code.remove` | scheme, code | Remove a code of your own. |

## library

| Command | Parameters | What |
|---|---|---|
| `library.list` |  | Your own price libraries, the built-in countries and what this estimate uses. |
| `library.search` | search?, limit?, offset? | Find articles with their price in the libraries that this estimate uses. row.setArticle puts one in the estimate. |
| `library.import` | fileName, content?, dataBase64?, columnMapping?, libraryId?, replace? | Keep a price list as your own library on this computer. Prices in the estimate stay; library.select lets the estimate use it. Give content for text, or dataBase64 for Excel and BC3. |
| `library.select` | libraryIds?, priceCountry? | Choose the libraries for this estimate, in order; this replaces the choice there was. Or choose the country of the built-in one. Prices in the estimate stay. |
| `library.rename` | id, name | Rename an own library. |
| `library.remove` | id | Remove an own library from this computer. Rows keep their prices. |
| `library.setPrice` | articleId, price? | Give an article a price of your own, or change it, in the currency of the estimate. It stays on this computer for all estimates, also when the library is updated. Rows keep their prices; priceUpdate.preview offers the new one. |
| `library.addArticle` | code?, description, resourceKind, unit, price? | Add an article of your own, on this computer. It comes in the own library own-articles, which this estimate then uses. row.setArticle puts it in the estimate. |

## priceUpdate

| Command | Parameters | What |
|---|---|---|
| `priceUpdate.preview` | catalogue?, limit?, offset? | Compare the prices of rows with an article (row.setArticle) with the libraries, or with a catalogue you give, and read what would change. Nothing changes yet. Only rows with status changed can be applied. Returns a proposalId. |
| `priceUpdate.apply` | proposalId, rowIds | Take over the new prices of a preview for these rows. |
| `priceUpdate.discard` | proposalId | Drop a preview. |

## resourcePrice

| Command | Parameters | What |
|---|---|---|
| `resourcePrice.list` | search?, limit?, offset? | The resources with their price, every one once: rows of the same kind, code, description, unit and price count together, with the total quantity. With variants: only the one on the screen. Not in it: rows with only a wage and no price, percentages over the rows above, and the own price of an item. A wage next to the price is not part of it. |
| `resourcePrice.set` | changes?, otherPricesFactor?, wages? | Give resources another price in all their rows at once. Only rows that still have the price of resourcePrice.list change; the id says which. A price from a library becomes a price of your own. |

## quantity

| Command | Parameters | What |
|---|---|---|
| `quantity.getSource` | rowId | Where the quantity of a row comes from. |
| `quantity.showSource` | rowId, index? | Go to the drawing, cell or model behind a quantity. Not for Excel files. |
| `quantity.linkMeasurement` | rowId, drawingId, measurementId | Let a row take its quantity and unit from a measurement on a drawing. Not for a row with measurement lines. |
| `quantity.linkCell` | rowId, sheetId, cell | Let a row take its quantity from a cell of a spreadsheet and stay linked to it. review.list shows when the cell has another value later; linking again takes it over. Not for a row with measurement lines. |
| `quantity.previewUpdate` | rows, limit?, offset? | Compare the quantities of items with a list from CAD or another program, matched by code, and read what would change. Nothing changes yet. Only rows with status changed can be applied. A code that is there twice, another unit or an item that takes its quantity from a drawing, cell or measurement lines is reported. ownLineQuantities: resources below it keep a quantity of their own. estimateTotal is without tax. Returns a proposalId. |
| `quantity.applyUpdate` | proposalId, rowIds | Take over the new quantities of a preview for these rows. Prices stay; resources with the same quantity as their item go along. |
| `quantity.unlink` | rowId | Cut the link between a row and the source of its quantity. The quantity stays. |

## drawing

| Command | Parameters | What |
|---|---|---|
| `drawing.list` |  | The drawings of the estimate with their scale and measurements. |
| `drawing.add` | fileName, dataBase64 | Add a PDF or DXF drawing to the estimate. A DXF has one page. Returns the id. |
| `drawing.show` | id, page? | Show a drawing. |
| `drawing.remove` | id | Remove a drawing. A row linked to one of its measurements keeps its quantity; a row linked to a sum is calculated again. |
| `drawing.calibrate` | id, page, points, meters | Set the scale of a page: two points and the real distance between them. Measurements on that page are calculated again, except counts and those of Open PDF Studio. |
| `drawing.measure` | id, page, kind, points, name? | Measure a length (m) or an area (m²) on a page that has a scale, or count things (st): one point for each, no scale needed. Returns the measurement with its id. |
| `drawing.removeMeasurement` | id, measurementId | Remove a measurement. A row linked to it keeps its quantity; a row linked to a sum is calculated again. |
| `drawing.importMeasurements` | id, export, allowUnverifiedSource? | Take over the measurements that Open PDF Studio exported for this drawing. They replace those of an earlier export. |
| `drawing.compare` | fromId, toId | What changed in the scale and measurements between two versions of a drawing. |

## model

| Command | Parameters | What |
|---|---|---|
| `model.add` | fileName, dataBase64 | Load an IFC model into the estimate. |
| `model.list` |  | The models of the estimate. |
| `model.listElements` | modelId?, search?, limit?, offset? | Elements of a model with their quantities, such as walls with their area. |
| `model.takeoff` | quantity, modelId?, elementIds?, rowId? | Add up a quantity of elements; with rowId the row takes the outcome over and stays linked (not a row with measurement lines). |

## viewer

| Command | Parameters | What |
|---|---|---|
| `viewer.select` | elementIds?, search? | Select elements in the 3D view, by id or by search. The model has to be loaded with model.add since the app started, also for the other viewer commands. |
| `viewer.getSelection` |  | The selected elements. |
| `viewer.setIsolated` | on | Show only the selected elements (on), or everything again. |
| `viewer.fit` |  | Fit the model in the 3D view. |

## modelUpdate

| Command | Parameters | What |
|---|---|---|
| `modelUpdate.preview` | fromId, toId, limit?, offset? | Compare two versions of a model and read which elements differ and which linked quantities would change. Nothing changes yet. Only rows with status changed can be applied. Returns a proposalId; limit and offset go for the rows and for the elements. |
| `modelUpdate.apply` | proposalId, rowIds | Take over the new quantities of a preview for these rows. |
| `modelUpdate.discard` | proposalId | Drop a preview. |

## review

| Command | Parameters | What |
|---|---|---|
| `review.list` | category?, limit?, offset? | Check the estimate: rows without a price, quantities whose source is gone or changed, and units that differ from their source. |
| `review.show` | category? | Open the checks on the screen. |

## report

| Command | Parameters | What |
|---|---|---|
| `report.show` | report | Show a report on the screen. Only the desktop app draws it; elsewhere the person prints it with File > Print. |
| `report.savePdf` | path, report?, pageSize?, pageOrientation?, overwrite? | Save a report as PDF. What you leave out is as on the screen. The path ends in .pdf. |
| `report.setPage` | pageSize?, pageOrientation? | Choose the paper for reports. |
| `report.setQuantities` | on | Show quantities in reports, or not. |

## view

| Command | Parameters | What |
|---|---|---|
| `view.showTab` | tab | Go to a part of the app. sheet.show opens a spreadsheet, report.show a report. |
| `view.setGrid` | grid | Choose the columns of the grid: ui1 and ui2 are the two full views, simple the short one. |
| `view.setPanel` | panel, on | Show a panel next to the grid, or not: project on the left, properties on the right. |
| `view.setGridZoom` | zoom | Zoom the grid, in percent. |
| `view.setZoom` | zoom | Zoom the whole app, in percent. |
| `view.zoomIn` |  | Make the whole app one step larger. |
| `view.zoomOut` |  | Make the whole app one step smaller. |
| `view.openDialog` | dialog | Open a window. Not while another one is open: the person may be working in it. |
| `view.closeDialog` |  | Close one of the windows of view.openDialog. What was filled in there and not applied is gone. |

## workspace

| Command | Parameters | What |
|---|---|---|
| `workspace.listLayouts` |  | The layouts of the screen, built in and your own. |
| `workspace.applyLayout` | id | Use a layout. |
| `workspace.saveLayout` | name, id? | Keep the screen as it is now as a layout, or replace one of your own. Returns the id. |
| `workspace.removeLayout` | id | Remove a layout of your own. |
| `workspace.openSecondScreen` |  | Open a second window to read drawings and where quantities come from. |

## settings

| Command | Parameters | What |
|---|---|---|
| `settings.get` |  | Read the settings of the app. |
| `settings.set` | values | Change settings of the app. Returns all of them as they are now. |
