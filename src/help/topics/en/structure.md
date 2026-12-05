---
title: Rows and structure
section: estimate
order: 10
keywords: row types, chapter, estimate item, monitoring item, calculation line, text line, blank line, add row, insert, move, delete, collapse, expand, tree, outline, indent, bold
---

Read this page to understand the kinds of rows in an estimate and how to add, move, delete and fold them.

## Kinds of rows

- **Chapter**: groups the work, for example "Foundations". A chapter can also hold sub-chapters, shown as sections.
- **Estimate item**: one part of the work with its own quantity, for example "Concrete floor". Its amount is the sum of the rows below it, or its own price if it has none.
- **Monitoring item**: an item inside an estimate item, to keep track of a part of it separately.
- **Calculation line**: one resource with a count, unit and price, such as material, labour or a subcontractor.
- **Text line**: a line of text for explanations or conditions, without amounts.
- **Blank line**: empty space to make the estimate easier to read.
- **Measurement line**: a small table under an item that adds up count × length × width × height. See [Measurement lines](help:measurement).

## Adding rows

Click the row where the new row should go, then use the **Rows** group on the **Budget** tab: **Chapter**, **Estimate item**, **Monitoring item**, **Calculation line**, **Text line** or **Blank line**. A new row lands next to or inside the row you are on. **Monitoring item** only works when you are in an estimate item; **Text line** and **Blank line** need a selected row.

You can also right-click a row and choose **Insert row above** or **Insert row below**. These add a calculation line.

## Moving rows

- Drag a row by the narrow handle at its left edge. A line shows where it will land; dropping on the middle of a chapter or item puts it inside.
- Right-click and choose **Indent** or **Outdent** to change the level, or **Move to...** to send it to another chapter.
- Or cut and paste, see [Editing and undo](help:editing).

## Deleting rows

Select the rows and click **Delete** in the **Rows** group, or right-click and choose **Delete**. Undo with `Ctrl+Z`.

## Collapsing and expanding

Click the small arrow at the left of a chapter or item to fold its rows away. To fold everything at once, use **Budget › Collapse** and pick a level: **Chapters**, **Sections**, **Estimate items**, **Monitoring items** or **Expand all**.

## The structure tree

The **Structure** panel on the left shows the estimate as a tree. Click a row to jump to it in the grid. Drag rows in the tree to move them. Right-click for **Move Up**, **Move Down**, **Move to...** and more. The list at the top chooses what the tree shows: **Chapters**, **Estimate items** or **Rows**. Opened the panel by accident or want more room? Fold it with its arrow; the **Structure** tab at the left edge opens it again.

## Formatting text lines

When the cursor is on a text line or blank line, the ribbon gets an extra tab, **Text Formatting**. There you make the text **Bold**, **Italic** or **Underline**, **Larger** or **Smaller**, align it **Left**, **Center** or **Right**, or **Clear formatting**.
