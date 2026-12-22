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
| **Ch.** | Code of the top-level chapter | chapter. Type in Ch. on a paragraph row to change the paragraph's code |
| **Paragraph** | Code of the paragraph | — |
| **Price** | Price per unit; on an item its own price. On a line with an hourly wage and no price of its own, the price is the hourly wage: an amount typed here becomes the line's own hourly wage | calculation line, item |
| **Per unit** | The norm: hours or consumption per unit (e.g. 0.5 h/m²). When the line has a capacity from UI-1, this shows norm ÷ capacity. When it is empty on a labour line in m² (or another unit than hours) with an hourly wage, the wage does not count yet: fill in the hours per unit. Labour in hours with a wage gets 1 by itself; if the line already had a price, the app first asks whether it may go | calculation line |
| **Hours** | Labour hours, see below | the **+** row |
| **Hourly wage** | Group A, B or C (the cell also shows the amount, e.g. C · 82), your own amount per hour, or empty; group rates in [Hours and markups](help:hours-and-markups) | calculation line |
| **Labour** to **Subcontr.** | The amount, split by type | — |
| **Costs u/d** | Amount ÷ count, for line and item | — |
| **Subtotal** | Line: its amount. Budget item: amount ÷ count. Monitoring item: sum of its lines. **+**: sum of Labour to Subcontr. | — |
| **Total** | Item: its amount. **+**: the amount of the chapter. Empty on a calculation line | — |

## Labour, Material, Equipment, Provisional and Subcontr.

Every calculation line splits its amount over these columns:

- **Labour** is Count × labour per unit. For cost type **Labour** the price is in Labour too.
- For cost type **Equipment** the price goes to Equipment, for **Provisional sum** to Provisional. For **Material** and for a line without a cost type it goes to Material.
- For cost type **Subcontractor** the whole amount goes to Subcontr.

You choose the cost type in the **Cost type** column, see [Columns and calculations](help:columns). You can also double-click a calculation line in one of these columns: **Labour** makes it Labour, **Material** Material, **Equipment** Equipment, **Provisional** Provisional sum and **Subcontr.** Subcontractor.

## Costs u/d

On a calculation line, **Costs u/d** is the price plus the labour per unit. When the line has a norm and no labour, it is norm ÷ capacity × price. Count × Costs u/d is always the amount under **Subtotal**.

## Hours

| Calculation line | Hours |
|---|---|
| with a norm and a rate group (any cost type; the group gives the labour) | Count × norm ÷ capacity |
| with a norm, without a rate group, cost type **Labour** | Count × norm ÷ capacity |
| without a norm, unit h, cost type **Labour** (or a rate group and no cost type) | the count |
| all other lines (Material, Equipment, Subcontractor or Provisional sum without a group; a norm without cost type or group, such as kg per m² from UI-1; Labour in m² without a norm) | empty |
| item and the **+** row | sum of the hours below, within the active variant |

On a calculation line or item you do not type hours: you change **Count** or **Per unit**. On a chapter's **+** row you can type hours; the norms below are then scaled pro rata. How that works is in [Hours and markups](help:hours-and-markups).

## Why is my number like this?

- **Hours on an item are not the count of the item.** An item of 28 m² with 6 labour hours below it shows 6 under Hours; the 28 is under Count.
- **Typing Per unit in UI-2** on a line without a cost type and without a rate group makes it Labour; the amount is then under Labour. If the line has a price, it calculates Count × norm × price.
- **Unit h does not make a line Labour by itself.** When you hire equipment by the hour, choose cost type **Equipment**. Choose **Labour** on a line in hours without a price and without a norm, and it gets rate group A and norm 1 and uses the rate of group A.
- **Per unit differs from the norm in UI-1.** UI-1 has a Prod. cap. column next to the norm; the line calculates with norm ÷ capacity. UI-2 has no such column, so it shows the result: norm 1 and capacity 10 is 0.1 per unit. When you type a new number on such a line in UI-2, it first asks whether the capacity may go.
- **Σ under Count.** The count of the item comes from its [measurement lines](help:measurement); the hours come from the calculation lines.
