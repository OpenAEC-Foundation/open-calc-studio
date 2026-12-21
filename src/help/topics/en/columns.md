---
title: Columns and calculations
section: estimate
order: 15
keywords: column, columns, display, view, UI-1, simple, norm, production rate, capacity, quantity, count, price/resource, unit price, amount, labour per unit, rate group, formula, calculation, wrong number, number, code, STABU, NL-SfB
---

Read this page to find out how the amount of a line comes about, or what a column in **UI-1** or **Simple** means. **UI-2** and the hours are in [Columns in UI-2 and hours](help:columns-ui2).

An estimate has one set of numbers. The displays **UI-1**, **UI-2** and **Simple** show them with different columns. Switch under **Budget › Display**. To hide a column, right-click its header.

## Calculation line and item

The labour per unit decides how a calculation line is calculated:

| Calculation line | Amount |
|---|---|
| without a norm, or with labour per unit | Count × (price + labour per unit) |
| with a norm, without labour | Count × norm ÷ capacity × price |

With a norm and a rate group, the labour per unit is norm ÷ capacity × rate of the group. Without a norm a line keeps its own labour, even when the group rate changes. That labour comes from an import or the **Labour per unit** field in [Guided estimate](help:calculation-wizard). An empty capacity counts as 1.

An estimate item adds up the amounts of the lines below it. Without lines, or when they add up to nothing, it uses its own price: Count × price. The unit price of an item is amount ÷ count, so a different count on an item with lines only changes the unit price.

### Example

In the sample estimate, the item **Excavate building pit** (92 m³) has two lines:

| Line | Calculation | Amount |
|---|---|---|
| Excavator, equipment | 18 h × € 80 | € 1,440.00 |
| Groundworker, labour, group A | 14 h × € 60 hourly wage of group A | € 840.00 |
| The item | € 1,440 + € 840 | € 2,280.00 |

The unit price of the item is € 2,280 ÷ 92 = € 24.78 per m³. The groundworker line uses the hourly wage of group A. Change it under **Hours & markups** and this line changes with it.

## Columns in every display

| Column | What you see | Editable on |
|---|---|---|
| **ID** | Sequence number of the row | — |
| **Type** | Kind of row, abbreviated (not in Simple) | — |
| **No.** | Number from the structure (01, 01.01); a top-level chapter shows its code. Double-click to pick a STABU or NL-SfB code for **Code** | — |
| **Description** | The text of the row | every row |
| **Count** | Typed, from measurement lines (**Σ**) or from a link | calculation line, item |
| **Unit** | m², h, pcs and so on | calculation line, item, text line |
| **Cost type** | Labour, Material, Equipment, Subcontractor or Provisional sum: decides which column the amount goes to and whether there are hours. Show or hide it with **Budget › Display › Cost type**. Unit h does not make a line Labour by itself | calculation line |
| **Branch** | Only when [variants](help:variants) are on | — |

## UI-1

UI-1 shows how a line is calculated from norm and capacity.

| Column | What you see | Editable on |
|---|---|---|
| **Code** | Your own code, for example from an import | every row |
| **Prod. rate** | Norm per unit, for example hours per m² | calculation line |
| **Prod. cap.** | Capacity, which divides the norm | calculation line |
| **Quantity** | Line: Count × norm ÷ capacity. Item: its count | item (changes the count) |
| **Adjustability** | V adjustable, A offer, N not adjustable, F fictitious | chapter |
| **Price/resource** | Price per unit of the resource; on an item its own price | calculation line, item |
| **Unit price** | Line: the amount of the line. Estimate item: amount ÷ count. Monitoring item: sum of its lines | — |
| **Amount** | Item and chapter: sum of everything below; empty on a calculation line | — |

The **Quantity** button under **Budget › Display** shows or hides the Quantity column.

## Simple

Next to the common columns, Simple only has **Code**, **Price**, **Unit price** and **Total**, with the same meaning as above. The **Cost type** column is here too: choose **Labour** and the amount counts as labour, not as material. You do not see a norm or labour here, but a line still uses them. If Count × Price is not the Unit price, look in UI-1 (norm and capacity) or UI-2 (labour).

The tender schedule is not a display of the grid but a report: **Reports › Tender schedule**. See [Reports, printing and PDF](help:reports).
