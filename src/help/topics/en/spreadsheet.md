---
title: Spreadsheets and Excel links
section: models
order: 25
keywords: sheet, sub-sheet, calculation sheet, worksheet, cell, formula, excel, xlsx, link quantity, update excel, side calculation
---

Sometimes a quantity needs a side calculation that does not fit in measurement lines: a reinforcement schedule, a mix ratio, a count from a table. For that the estimate has its own spreadsheets, and a quantity can be linked to a cell in such a sheet or in an Excel file.

## Spreadsheets in the estimate

The sheets are saved with the estimate.

- Open them with **Spreadsheets** in the menu on the left, or with **New sheet** on the **Spreadsheet** tab.
- Each sheet has its own tab at the bottom. Click **+** to add one; right-click a tab to **Rename** or **Delete** it.
- `Ctrl+Z` brings a deleted sheet back. Rows that took their quantity from that sheet keep the last number; the question beforehand names them.
- Type values or formulas in the cells. The **Spreadsheet** tab has buttons for bold, alignment, number format, decimals and text size.
- **Back to estimate** takes you back to the estimate.

## Link a quantity to a cell

1. In the estimate, right-click the item or line whose quantity you want to link.
2. Choose **🔗 Link quantity (spreadsheet/PDF/IFC)...**.
3. On the **Spreadsheet** tab of the window, choose the **Sheet** and type the **Cell reference**, for example A5.
4. Check the **Value** shown and click **Link cell**.

The quantity takes the value of the cell, and a link icon shows in the quantity column. When you change the cell later, the quantity follows. To see where a quantity comes from, see [Quantity origin](help:quantity-origin).

To undo the link, right-click the row and choose **Remove quantity link**.

## Link a quantity to an Excel file

1. Right-click the row and choose **Link to Excel...**.
2. Click **Choose file...** and pick an Excel file (.xlsx, .xls, .ods or .csv).
3. Choose the sheet, click the cell and click **Select**.

The value of the cell becomes the quantity. A cell with an Excel error, or a formula that was never calculated in Excel, has no usable value: open the file in Excel, save it and choose again.

When the Excel file changes, click **Update Excel** on the **Budget** tab to read all linked cells again. This button appears once the estimate has an Excel link, and reading the files again works in the desktop app.

> Measurement lines and a linked quantity do not go together: linking a quantity removes the measurement lines of that item, after asking first.
