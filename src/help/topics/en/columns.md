---
title: Columns and calculations
section: estimate
order: 15
keywords: column, columns, display, view, UI-1, UI-2, simple, hours, norm, production rate, capacity, quantity, count, price/resource, unit price, amount, costs u/d, subtotal, labour, material, equipment, provisional, subcontracting, rate group, formula, calculation, wrong number
---

Read this page to find out what a column in the grid means, or when an amount or a number of hours is not what you expect.

An estimate has one set of numbers. The displays **UI-1**, **UI-2** and **Simple** show them with different columns. Switch under **Budget › Display**. To hide a column, right-click its header.

## Calculation line and item

The amount of a calculation line depends on the norm:

| Calculation line | Amount |
|---|---|
| without a norm | Count × (price + own labour per unit) |
| with a norm and a rate group | Count × (price + norm ÷ capacity × rate of the group) |
| with a norm, without a rate group | Count × norm ÷ capacity × price |

An empty capacity counts as 1. Own labour per unit comes from an import, the sample estimate or the **Labour per unit** field in [Guided estimate](help:calculation-wizard).

An estimate item adds up the amounts of the lines below it. Without lines, or when they add up to nothing, it uses its own price: Count × price. The unit price of an item is amount ÷ count.

### Example

In the sample estimate, the item **Excavate building pit** (92 m³) has two lines:

| Line | Calculation | Amount | Hours |
|---|---|---|---|
| Excavator, equipment | 18 h × € 80 | € 1,440.00 | empty |
| Groundworker, labour, group B, no norm | 14 h × € 60 own labour | € 840.00 | 14 |
| The item | € 1,440 + € 840 | € 2,280.00 | 14 |

The unit price of the item is € 2,280 ÷ 92 = € 24.78 per m³. The groundworker keeps his € 60, even when group B has a different rate: a group rate only applies to lines with a norm. Machine hours are not labour hours.

## Columns in every display

| Column | What you see | Editable on |
|---|---|---|
| **ID** | Sequence number of the row | — |
| **Type** | Kind of row, abbreviated (not in Simple) | — |
| **No.** | Number from the structure (01, 01.01); a top-level chapter uses its code | — |
| **Description** | The text of the row | every row |
| **Count** | Typed, from measurement lines (**Σ**) or from a link | calculation line, item |
| **Unit** | m², h, pcs and so on | calculation line, item, text line |
| **Branch** | Only when [variants](help:variants) are on | — |

## UI-1

UI-1 shows how a line is calculated from norm and capacity.

| Column | What you see | How it is calculated | Editable on |
|---|---|---|---|
| **Code** | Your own code, for example from an import | typed | every row |
| **Prod. rate** | Norm per unit, for example hours per m² | typed | calculation line |
| **Prod. cap.** | Capacity | divides the norm | calculation line |
| **Quantity** | Line: quantity of the resource. Item: its count | Count × norm ÷ capacity | item (changes the count) |
| **Adj.** | V adjustable, A offer, N not adjustable, F fictitious | chosen | chapter |
| **Price/resource** | Price per unit of the resource; on an item its own price | typed | calculation line, item |
| **Unit price** | Line: the amount of the line. Estimate item: amount ÷ count. Monitoring item: sum of its lines | calculated | — |
| **Amount** | Item and chapter: sum of everything below; empty on a calculation line | calculated | — |

The **Quantity** button under **Budget › Display** shows or hides the Quantity column.

## UI-2

UI-2 splits the costs by type and counts the hours. A chapter row stays empty; its totals are on the row with **+** below the chapter.

| Column | What you see | How it is calculated | Editable on |
|---|---|---|---|
| **Ch.** | Code of the chapter | from the chapter | chapter |
| **Paragraph** | Code of the sub-chapter | from the section | — |
| **Price** | Price per unit; on an item its own price | typed | calculation line, item |
| **Norm** | Hours or consumption per unit | typed | calculation line |
| **Hours** | Labour hours | see below | the **+** row (spreads pro rata) |
| **Rate** | Rate group A, B or C | chosen; the rate per group is in [Hours and markups](help:hours-and-markups) | calculation line |
| **Labour** to **Subcontr.** | The amount, split by type | see below | — |
| **Costs u/d** | Line: price + labour per unit. Item: total ÷ count | calculated | — |
| **Subtotal** | Line: its amount. Item: as Unit price in UI-1. **+**: sum of Labour to Subcontr. | calculated | — |
| **Total** | Item and chapter: sum of everything below | calculated | — |

Every calculation line splits its amount over five columns. **Labour** is Count × labour per unit. The rest goes to the column of its type: equipment to **Equipment**, other to **Provisional**, all other types to **Material**. For a subcontractor the whole amount goes to **Subcontr.** Double-click one of these columns on a calculation line to change its type.

### Hours

| Calculation line | Hours |
|---|---|
| with a norm, and a rate group, type labour or no type | Count × norm ÷ capacity |
| labour or rate group, unit h, no norm | the count |
| material, equipment, subcontractor or other without a rate group | empty |
| item and the **+** row | sum of the hours below |

On a line or a post you do not type hours: you change the count or the norm. Type a number of hours on a chapter's **+** row and the norms of the lines below are scaled pro rata. Hours entered without a norm stay as they are. **Hours & markups** counts with the same rule.

## Simple

Next to the common columns, Simple only has **Code**, **Price**, **Unit price** and **Total**, with the same meaning as above. You do not see a norm here, but a line still uses it. If Count × Price is not the Unit price, look in UI-1.

The tender schedule is not a display of the grid but a report: **Reports › Tender schedule**. See [Reports, printing and PDF](help:reports).

## Why is my number like this?

- **Hours on an item are not the count of the item.** An item of 28 m² with 6 labour hours below it shows 6 under Hours; the 28 is under Count.
- **A new group rate does not change my line.** The rate only recalculates lines with a norm. A line without a norm keeps its own price and labour.
- **Unit h on an empty calculation line** makes it labour with rate group A and norm 1. The line then uses the rate of group A.
- **Σ under Count.** The count of the item is the total of its measurement lines. The Σ is only under Count: hours come from the calculation lines, not from the measurement lines. See [Measurement lines](help:measurement).
- **Different count on the item, same amount.** An item with lines costs the sum of those lines. Type a different count on the item and only the unit price changes.
