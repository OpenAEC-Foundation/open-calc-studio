---
title: Editing and undo
section: estimate
order: 20
keywords: type, change, edit cell, select, copy, cut, paste, clipboard, excel, undo, redo, history, find, replace, search, delete
---

This page explains how to change values in the grid, copy and move rows, undo mistakes and find text in a large estimate.

## Typing in cells

Click a cell you can change and start typing; or select it with the arrow keys and just type, or press `Enter` or `F2`.

- `Enter` confirms and moves one row down.
- `Tab` confirms and moves to the next cell you can change; `Shift+Tab` goes back.
- `Escape` stops editing and leaves the cursor on the cell.
- A number that is not right, such as `12,5x`, keeps the cell open, with a red border and a short hint. Correct it, or press `Escape` to keep the old value.
- `Delete` empties the cell, or that column in all selected rows. It does not delete rows; see [Rows and structure](help:structure).
- `Backspace` empties the cell and starts editing it.
- `Ctrl+D` takes over the value from the row above. With several rows or a block of cells selected, the top cell goes to all cells below it.

Point at a text that does not fit in its cell to read all of it.

Cells that are calculated, such as totals, cannot be typed in.

## Selecting

- To select several rows, click the first row, then hold `Shift` and click the last row, or press `Shift+Arrow down`. The narrow handle at the left edge of a row also selects the row.
- To select a block of cells, drag across them with the mouse. The status bar then shows the sum, count and average of the selected values.

## Copy, cut and paste rows

1. Select the rows.
2. Press `Ctrl+C` to copy or `Ctrl+X` to cut. You can also use **Copy** and **Cut** in the **Clipboard** group of the **Budget** tab.
3. Click the row after which the rows should go.
4. Press `Ctrl+V` or click **Paste**.

To move rows a little, select them and press `Alt+Arrow up` or `Alt+Arrow down`. They stay in their own chapter or item.

Rows below a copied chapter or item come along. Cut rows only leave their old place when you paste. You can paste into another open estimate too.

### To and from Excel

When you copy rows, they are also put on the clipboard as text, so you can paste them straight into Excel. A selected block of cells is copied the same way, with full numbers. `Ctrl+V` in the grid pastes that block too, from the active cell on. Right-click and **Copy to Excel** does this too.

Pasting cells from Excel into the estimate grid is not possible. To bring a spreadsheet in, use [Import](help:import), or paste it into a sheet under [Spreadsheets](help:spreadsheet).

## Undo and redo

- `Ctrl+Z` undoes the last change; `Ctrl+Y` or `Ctrl+Shift+Z` redoes it.
- The same buttons are in the title bar and in the **History** group of the **Budget** tab.
- Click the small arrow next to **Undo** to see a list of recent changes (**Undo up to…**). Click a step to undo everything up to and including that step.

The program remembers up to 50 steps per estimate.

## Find and replace

1. In the **Estimate** view, press `Ctrl+F`. A small panel opens at the top right of the grid.
2. Type what you look for. It searches descriptions, codes and numbers, not case-sensitive. The panel shows how many results there are.
3. Press `Enter` for the next result, `Shift+Enter` for the previous one.
4. To replace, type the new text in the second box and click **Replace** for this result or **All** for all results.

Numbers are only found, never replaced. Close the panel with `Escape`. A replacement can be undone with `Ctrl+Z`.
