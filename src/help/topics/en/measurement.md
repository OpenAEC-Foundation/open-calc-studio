---
title: Measurement lines
section: estimate
order: 50
keywords: measurements, dimensions, take-off, quantity, length, width, height, count, sum, deduction, measurement sheet, decimals, rounding, shape, formula
---

Measurement lines show how you arrived at the quantity of an item: one line per wall, floor or opening, with its dimensions. The item quantity becomes the total of the lines, and the lines can be printed as a measurement sheet with the estimate.

## Add measurement lines

Measurement lines belong to an estimate item or a monitoring item. They are available in the views **UI-1**, **UI-2** and **Simple**.

1. Click the item, or a calculation line under it.
2. On the **Budget** tab, click **Measurement line**. You can also right-click the item and choose **Add measurement lines**.
3. A small table opens under the item. If the item already had a quantity, it becomes the count of the first line, so the total does not change.
4. Fill in **Description**, **Count**, **Length**, **Width** and **Height**.
5. Click **+ Line** for the next line.

## How a line is calculated

- A line multiplies the fields you filled in. Empty fields do not count. A line with only a description counts as 0, so you can use it as a remark.
- A line with one filled field counts that number as typed.
- Type a negative number for a deduction, such as a window opening in a wall.
- The **Total** of all lines becomes the quantity of the item.
- Under **Line type** you can choose a triangle, circle, cylinder and other shapes. The shape is multiplied by the count; for round shapes the diameter goes under **Length**.
- Type a line formula such as `=a*b*c/2` in the description, where a is the count, b the length, c the width and d the height.
- Type `=` in a field to calculate with other lines or items; see below.

You can paste a block from Excel into the lines: the columns are read as description, count, length, width and height.

If you change the item quantity by hand, a warning shows that it differs from the total of the lines. Click **Use total** to take the total again.

## Surcharge, such as cutting waste

To add a percentage on top of the lines, such as 10% cutting waste on floor joists, use a surcharge line.

1. Add a new line below the others.
2. Click the **Line type** button before the description and choose **Surcharge %**.
3. **Count** defaults to 10%. To change it to 20%, type `20` or `20%`.

The line adds that percentage of all regular lines above it. A deduction, such as an opening, is subtracted first. For `10 % of 44.00 m`, the result is 4.40. If the lines above total zero, the surcharge is zero too. It updates when you change a line above. Subtotals and other surcharge lines do not count, so 10% cutting waste and 5% overlap are both taken over the same total.

## Calculate with other lines

Type `=` in a field and click what you want to use. The reference appears in brackets in the field and follows its source when that changes.

| You click | In the field | Meaning |
|---|---|---|
| a field of this item | `[R1.L]` | the length of line 1 |
| the **Partial** (result) of a line | `[R3]` | what line 3 adds up to |
| another item | `[21.01.003]` | the quantity of that item |

Drag across fields or partials to add them up: that gives `=SUM([R1]:[R3])`. Shift-click works too. Type `MIN` and `MAX` yourself. Empty fields and lines with only a description do not count.

If the factor belongs to each line separately, use an own column instead. Click **+** in the header of the table, name the column, for example *Waste*, and fill in a factor per line, such as `1.1`. An own column multiplies the result of the line. An item has at most four own columns.

## Decimals

Line results and the total are rounded to 3 decimal places by default. To change this, go to **Budget › Project details** and open the **Measurement sheet** card. Numbers you type stay as you typed them. The setting also applies to the printout and to BC3 files.

## The measurement sheet

To print the lines as an appendix to the estimate, choose **Measurements** on the **Reports** tab. See [Reports](help:reports).

Follow the [wall example](help:measurement-example) to trace quantities through to their cost.
