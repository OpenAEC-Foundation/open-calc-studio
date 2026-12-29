---
title: Reports, printing and PDF
section: reports
order: 10
keywords: print, pdf, report, printout, paper, a4, a3, landscape, portrait, logo, header, quotation for client, tender schedule, work description, language, measurement sheet, project documents, presupuesto, cuadro de precios, price list, resumen, justificación de precios, listado de recursos, mediciones, price justification, resource list, largest items, costs per chapter, cost per m2, spain, mexico, order list, supplier, purchase, ordering, request a quotation
---

Reports turn your estimate into documents for others: a contract sum for the client, a work description without amounts, a tender schedule or a measurement sheet. You choose the kind of report, check it on screen, and print it or save it as a PDF.

## Choose a report

On the **Reports** tab, in the **Reporting** group, click the report you need. **Progress** and **Certificate** are in the **Execution** group, next to **Export**. The report opens on screen, and **Reports** in the menu on the left takes you back to it.

| Report | What it shows |
| --- | --- |
| **Work descr.** | Descriptions without amounts |
| **Main contract** | The contract sum for the client |
| **Subcontract** | The outsourced work |
| **Tender schedule** | The priced schedule with quantities |
| **Post-calc** | A review afterwards of what the work turned out to cost |
| **Bouw 1** and **Bouw 2** | Two fixed output layouts |
| **Client budget** | An overview for the client's management |
| **Measurements** | The measurement lines of each item, as an appendix to the estimate |
| **Progress** | The state of the work for one term: per item what was estimated, the quantity done and what is done in previous terms, in this term and in total, with the measurement lines of the term |
| **Certificate** | What the client pays for one term: value of the work, previous terms, retention, advance and VAT |

When the estimate has variants, the report shows only the chosen variant. See [Variants](help:variants).

**Progress** and **Certificate** are about one term from [Terms: how far the work is](help:execution). In the bar above the report you choose the term. For **Progress**, tick **At contract sum level** to show the amounts with the markups instead of in direct costs; with that report open, **Excel Export** saves it as an Excel file with the same lines and amounts. The lines of the certificate are explained in [Reports for the client in Execution](help:execution-certificate).

### Project documents

In the **Project** group, the button **Project documents** opens a list of overviews:

| Overview | What it shows |
| --- | --- |
| **Resource list** | All resources of the estimate together, per kind (labour, equipment, materials, other); equal resources add up |
| **Order list** | The material per supplier and kind of material, to ask for a quotation or to order |
| **Largest items** | The items from large to small, with amount, share and cumulative share |
| **Costs per chapter** | The amount and share of each chapter, and the amount per m² |

The other overviews each add up to the direct costs: the total of the estimate without markups and tax. A price on the item itself and markup lines inside an item (a percentage of the lines above it) are not resources; the resource list puts them together on one line at the bottom. A difference caused by rounding is on the line **Rounding**.

The amount per m² appears when the key figure **BVO** (gross floor area) is filled in under **Project details**.

### Order list per supplier

The order list adds up equal articles, for each supplier apart. The supplier is the name of the own price list you added the article from. Material from the built-in country library or from an own recipe, own articles and lines you typed yourself are under **Supplier unknown**. So is an article with another code typed over it.

The list has every line with the cost type material or without a cost type, and everything from an own price list. Hours and subcontracting are not on it. Once the contract is laid down, approved extra and omitted work counts, and extra work that is still open does not.

In the bar above the report you choose:

- **Supplier**: all suppliers or one. The choice appears when the estimate has material of more than one supplier. Choose one supplier before you send the list.
- **Show prices**: the prices, the amounts and the share of each article and each kind of material in the material on the list. This shows where most of the material money goes. Prices are off by default.

An article without a price stays on the list. With prices on it says **to request**, and under the total you see how many articles are not counted. The quantities are those of the estimate: they are not rounded up to whole packages. A price on the item itself is not an article, so it is not on the list. A line you typed yourself with only wage is missing too: fill in the material price to get it on the list.

With another estimate both choices are back to the default. With this report, **Excel Export** saves the whole estimate, with prices; so send a supplier the PDF or the print.

### Documents for Spain and Mexico

When the estimate's country is Spain or Mexico, the same list also has these documents:

| Document | What it shows |
| --- | --- |
| **Measurements** (*Mediciones*) | Per chapter each item with its long text, measurement lines and quantity, without prices |
| **Estimate and measurements** (*Presupuesto y mediciones*) | Per chapter each item with its long text, its measurement lines, quantity, price and amount, the chapter totals and the total direct costs |
| **Estimate** (*Presupuesto*) | Per chapter each item with quantity, price and amount, without measurement lines |
| **Estimate summary** (*Resumen de presupuesto*) | The chapters with their amount and share, the markups and the tax as under the estimate, and the total also in words |
| **Price list no. 1** (*Cuadro de precios nº 1*) | The unit price of each item in figures and in words, in Spanish |
| **Price list no. 2** (*Cuadro de precios nº 2*) | The unit price of each item split into labour, equipment, materials and the rest |
| **Price justification** (*Justificación de precios*) | Per item the lines its price is made of, per unit: quantity × price = amount, adding up to the unit price |

Price list no. 2 splits the price over the item's quantity. An item without a quantity shows only its total. In Spanish the resource list is called *Listado de recursos*.

## Options

In the **Display** group:

- **A4**, **A3**, **Letter** or **Tabloid**, and **Portrait** or **Landscape**, set the paper.
- **Logos** sets your own logos (PNG, JPG or WebP). The right logo appears top right on every report; the left logo only appears on Bouw 1. The logos are saved with the estimate. With the gear in the window you can also use them for new estimates.
- **Properties** opens the report properties.

In **Report properties** you choose:

- **Show quantities**: quantity, unit and unit price columns. Off shows descriptions and amounts only.
- **Highlight changes**: show tracked changes in the PDF too.
- **Subtotal per chapter only**: a compact report with only the chapters, their subtotals and the markups.
- **Show adjustable (V)**: the column that marks adjustable work.
- **Subtotal amounts only (main contract)**: hides the unit prices and amounts per line.
- **Header**: the height of the header and the colour of its accent line. **Default** restores both.

## Print or save as PDF

- **Print** makes the report and opens it in your PDF viewer, where you print it. `Ctrl+P` and **File › Print** do the same for the current report.
- **PDF Export** asks where to save the PDF, then opens it.

In the browser version both open the browser's print window, where you can also save as PDF.

## Report language

Reports can be in another language than the program, for example when your client speaks another language. Open **File › Preferences** and choose the **Report language** on the **General** tab. **Same as interface** follows the language of the program.


## Paper size and tax name

Choose **A4**, **A3**, **Letter** or **Tabloid** in the report ribbon. Your choice is remembered for the next session. Without a saved choice, a project/computer country of Mexico or the United States starts on Letter; other countries start on A4. Bouw 1, Bouw 2 and Client budget keep their landscape layout on the chosen sheet. Quotation PDFs use the chosen sheet in portrait; A4 stationery is fitted without stretching.

Tax labels follow the project country, for example GST for Australia. The report uses its own project's country even when another document is active. Changing the tax name does not change percentages or prices.
