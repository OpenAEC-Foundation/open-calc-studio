---
title: Where a quantity comes from
section: models
order: 30
keywords: origin, source, link, linked quantity, traceability, check quantity, price source, catalogue, where from
---

Use this page when you want to know where a number in the estimate comes from: typed by hand, measured on a drawing, taken from a model or calculated in a spreadsheet.

## Opening the quantity origin

A row whose quantity is linked to a source shows a small link symbol in its quantity cell. A row whose quantity is the sum of its measurement lines shows a **Σ**. A calculation line with exactly the quantity of its item shows an **↑**: it follows the item when the measurement lines change. Type another number there and the symbol goes away; the line no longer follows the item. Lines from your own cost recipe show an **↑** too: they follow the item at a fixed ratio, such as 0.6 m² per m, also without measurement lines.

1. Click the symbol in the quantity cell.
2. The window **Quantity origin** opens.

You also find the same card in the **Properties** panel on the right when you select a row.

## What the card tells you

The card shows the current quantity and a label for the kind of source: **Manual entry**, **PDF measurement**, **IFC quantity**, **Spreadsheet cell**, **External Excel reference**, **Measurement lines** or **Follows the item**. Below that, depending on the source:

- **Sources** lists the drawing and page, the model elements or the cell the quantity comes from.
- **Calculation / reference** shows the formula or cell reference.
- A line "Linked on … · source value …" tells you when the link was made and what the source gave then.

Watch for the warnings:

| Warning | What it means |
| --- | --- |
| The source is unavailable | The drawing, model or cell can no longer be found. The row keeps its last known quantity. |
| The linked source currently returns … | The source now gives a different number than the row. Decide which one is right. |
| Source unit … differs from row unit … | For example m² against m. Nothing is converted for you. |
| Review source identity | Imported measurements could not be matched to the drawing for certain. |

## Going to the source

Click **Open source** to jump to the place the number comes from: the measurement on the drawing, the cell in the spreadsheet, or the elements in the 3D view. For a model, the IFC file has to be open again in the 3D view before the elements can be highlighted.

The [Review center](help:review-center) lists every row where one of these warnings applies.

## Where a price comes from

A row whose price was taken from a price library also shows a **Price source** card in the **Properties** panel: the **Catalogue**, the source, the **Price date** and the **Applied source price**. If you changed the price yourself, the card says so. More about libraries in [Price libraries](help:price-libraries).
