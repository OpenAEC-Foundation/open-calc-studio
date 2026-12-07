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
- Under **Shape** you can choose a triangle, circle, cylinder and other shapes. The shape is multiplied by the count; for round shapes the diameter goes under **Length**.
- Type a line formula such as `=a*b*c/2` in the description, where a is the count, b the length, c the width and d the height.
- Type `=` in a field and click a field of this or another item to refer to it.

You can paste a block from Excel into the lines: the columns are read as description, count, length, width and height.

If you change the item quantity by hand, a warning shows that it differs from the total of the lines. Click **Use total** to take the total again.

## Decimals

Line results and the total are rounded to 3 decimal places by default. To change this, go to **Budget › Project details** and open the **Measurement sheet** card. Numbers you type stay as you typed them. The setting also applies to the printout and to BC3 files.

## The measurement sheet

To print the lines as an appendix to the estimate, choose **Measurements** on the **Reports** tab. See [Reports](help:reports).

Follow the [wall example](help:measurement-example) to trace quantities through to their cost.
