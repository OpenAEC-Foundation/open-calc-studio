---
title: Columns in UI-2 and hours
section: estimate
order: 16
keywords: UI-2, hours, labour hours, labour, material, equipment, provisional, subcontracting, subcontractor, other, type, costs u/d, subtotal, total, ch., chapter number, paragraph, rate group, pro rata, spread hours, plus row
---

Read this page when you work in **UI-2**: the amount split by type of cost, and the labour hours. How the amount of a line comes about is in [Columns and calculations](help:columns).

In UI-2 a chapter row only shows its number, codes and description; its totals are on the **+** row below it. Only top-level chapters get such a row. A paragraph counts in the **+** row of its chapter.

## Columns

| Column | What you see | Editable on |
|---|---|---|
| **Ch.** | Code of the top-level chapter | chapter; on a paragraph, the paragraph's own code |
| **Paragraph** | Code of the paragraph | — |
| **Price** | Price per unit; on an item its own price | calculation line, item |
| **Norm** | Hours or consumption per unit | calculation line |
| **Hours** | Labour hours, see below | the **+** row |
| **Rate** | Rate group A, B or C; rates in [Hours and markups](help:hours-and-markups) | calculation line |
| **Labour** to **Subcontr.** | The amount, split by type | — |
| **Costs u/d** | Line: price + labour per unit. Item: amount ÷ count | — |
| **Subtotal** | Line: its amount. Item: as **Unit price** in UI-1. **+**: sum of Labour to Subcontr. | — |
| **Total** | Item: its amount. **+**: the amount of the chapter. Empty on a calculation line | — |

## Labour, Material, Equipment, Provisional and Subcontr.

Every calculation line splits its amount over these columns:

- **Labour** is Count × labour per unit. For cost type labour the price is in Labour too.
- For equipment the price goes to **Equipment**, for other to **Provisional**. For material and for a line without a cost type it goes to **Material**.
- For a subcontractor the whole amount goes to **Subcontr.**

The **Cost type** column shows the type of each line. Show or hide it with **Budget › Display › Cost type**; it works in UI-1, UI-2 and Simple. Double-click the cell to choose another cost type. You can also double-click the calculation line in one of the columns above: **Labour** makes it labour, **Material** material, **Equipment** equipment, **Provisional** other and **Subcontr.** subcontractor.

## Costs u/d

On a calculation line, **Costs u/d** is the price plus the labour per unit. When the line has a norm and no labour, it is only the price, and Count × Costs u/d is not the amount: the line calculates Count × norm ÷ capacity × price. The amount is under **Subtotal**.

## Hours

| Calculation line | Hours |
|---|---|
| with a norm and a rate group (any cost type; the group gives the labour) | Count × norm ÷ capacity |
| with a norm, without a rate group, cost type labour | Count × norm ÷ capacity |
| without a norm, unit h, cost type labour (or a rate group and no cost type) | the count |
| all other lines (material, equipment, subcontractor or other without a group; a norm without cost type or group, such as kg per m² from UI-1; labour in m² without a norm) | empty |
| item and the **+** row | sum of the hours below, within the active variant |

On a calculation line or item you do not type hours: you change **Count** or **Norm**. On a chapter's **+** row you can type hours. The norms of the lines below are then scaled pro rata. Hours entered without a norm stay as they are; a total lower than those fixed hours is ignored. **Hours & markups** counts with the same rule.

## Why is my number like this?

- **Hours on an item are not the count of the item.** An item of 28 m² with 6 labour hours below it shows 6 under Hours; the 28 is under Count.
- **Typing a norm in UI-2** on a line without a cost type and without a rate group makes it labour. The amount does not change; it moves to Labour.
- **Unit h on an empty calculation line** makes it labour with rate group A and norm 1. The line then uses the rate of group A.
- **Σ under Count.** The count of the item comes from its [measurement lines](help:measurement); the hours come from the calculation lines.
